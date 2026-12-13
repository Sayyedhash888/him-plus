export interface PtyRunState {
  pid?: number;
  shell: string;
  ready: boolean;
  outputTail: string;
  lastDataAt: number;
  hasUncommittedInput: boolean;
  commandInFlight: boolean;
}

export interface PtyRunAdapter {
  platform: NodeJS.Platform;
  getPid?(): number | undefined;
  waitUntilReady(): Promise<void>;
  getChildPids(parentPid: number): Promise<number[]>;
  killChildTree(pid: number): Promise<void>;
  write(data: string): void;
  sleep(ms: number): Promise<void>;
  now(): number;
}

export interface PtyRunOutcome {
  ok: boolean;
  interrupted: boolean;
}

const MAX_OUTPUT_TAIL = 800;

/** Strip ANSI CSI, OSC, and simple ESC sequences so prompt detection sees plain text. */
export function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '');
}

export function appendOutputTail(current: string, chunk: string): string {
  const cleaned = stripAnsi(chunk).replace(/\r\n/g, '\n').replace(/\r/g, '');
  const combined = `${current}${cleaned}`;
  return combined.length > MAX_OUTPUT_TAIL
    ? combined.slice(combined.length - MAX_OUTPUT_TAIL)
    : combined;
}

export function isAtShellPrompt(outputTail: string, shell: string): boolean {
  const normalized = stripAnsi(outputTail).replace(/\r\n/g, '\n').replace(/\r/g, '');
  const lastLine = (normalized.split('\n').pop() ?? '').trimEnd();
  if (!lastLine) return false;
  const lower = shell.toLowerCase();
  if (lower.includes('powershell') || lower.includes('pwsh')) {
    return /^PS(?: [^\n>]*)?>+$/.test(lastLine);
  }
  if (lower.includes('cmd')) {
    return /^[A-Za-z]:\\[^\n>]*>$/.test(lastLine);
  }
  return /[$#%]$/.test(lastLine);
}

/** Focus events and terminal query replies from xterm should not count as typed user input. */
export function isTerminalControlReply(data: string): boolean {
  return /^(?:\x1b\[[IO]|\x1b\[[0-9;?]*[cRn])+$/.test(data);
}

export function updateInputTracking(
  state: Pick<PtyRunState, 'hasUncommittedInput' | 'commandInFlight'>,
  data: string,
): void {
  if (!data || isTerminalControlReply(data)) return;
  if (data.includes('\r') || data.includes('\n')) {
    state.hasUncommittedInput = false;
    state.commandInFlight = true;
    return;
  }
  if (data.includes('\x03') || data.includes('\x1b')) {
    state.hasUncommittedInput = false;
    return;
  }
  // Strip ANSI navigation keys before checking for printable/edit input.
  const plain = stripAnsi(data);
  if (plain.length > 0) {
    state.hasUncommittedInput = true;
  }
}

export function parseChildPidList(stdout: string, excludePid?: number): number[] {
  const pids: number[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const num = Number(line.trim());
    if (Number.isInteger(num) && num > 0 && num !== excludePid) {
      pids.push(num);
    }
  }
  return pids;
}

async function waitForOutputQuiet(
  state: PtyRunState,
  adapter: PtyRunAdapter,
  quietMs: number,
  timeoutMs: number,
): Promise<void> {
  const deadline = adapter.now() + timeoutMs;
  while (adapter.now() < deadline) {
    if (adapter.now() - state.lastDataAt >= quietMs) return;
    await adapter.sleep(30);
  }
}

async function waitForPromptOrQuiet(
  state: PtyRunState,
  adapter: PtyRunAdapter,
  timeoutMs: number,
): Promise<void> {
  const deadline = adapter.now() + timeoutMs;
  while (adapter.now() < deadline) {
    const settled = adapter.now() - state.lastDataAt >= 60;
    if (settled && isAtShellPrompt(state.outputTail, state.shell)) return;
    await adapter.sleep(40);
  }
}

/**
 * Ensures the target PTY session is back at a clean shell prompt before sending
 * a new command. Terminates any foreground child process tree first so a
 * blocking stdin read (e.g. std::getline / input()) cannot swallow the command.
 */
export async function prepareAndRunPtyCommand(
  state: PtyRunState,
  adapter: PtyRunAdapter,
  command: string,
): Promise<PtyRunOutcome> {
  await adapter.waitUntilReady();

  const shellPid = adapter.getPid?.() ?? state.pid;
  let interrupted = false;
  let childPids = shellPid ? await adapter.getChildPids(shellPid) : [];

  if (childPids.length > 0) {
    interrupted = true;
    await Promise.all(childPids.map((cpid) => adapter.killChildTree(cpid)));
    const killDeadline = adapter.now() + 1500;
    while (adapter.now() < killDeadline && shellPid) {
      childPids = await adapter.getChildPids(shellPid);
      if (childPids.length === 0) break;
      await adapter.sleep(60);
    }
    await waitForPromptOrQuiet(state, adapter, 500);
  } else if (
    !isAtShellPrompt(state.outputTail, state.shell) &&
    (state.commandInFlight || state.hasUncommittedInput)
  ) {
    // Handle shell-builtin blocking prompts (e.g. PowerShell Read-Host or Start-Sleep).
    interrupted = true;
    adapter.write('\x03');
    await waitForPromptOrQuiet(state, adapter, 500);
  }

  if (state.hasUncommittedInput) {
    // Clear any partial text typed on the prompt line without submitting it.
    adapter.write(adapter.platform === 'win32' ? '\x1b' : '\x15');
    state.hasUncommittedInput = false;
    await adapter.sleep(50);
  }

  await waitForOutputQuiet(state, adapter, 50, 250);

  adapter.write(`${command}\r`);
  state.commandInFlight = true;
  state.hasUncommittedInput = false;

  return { ok: true, interrupted };
}
