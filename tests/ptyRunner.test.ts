import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appendOutputTail,
  isAtShellPrompt,
  isTerminalControlReply,
  parseChildPidList,
  prepareAndRunPtyCommand,
  stripAnsi,
  updateInputTracking,
  type PtyRunAdapter,
  type PtyRunState,
} from '../electron/ptyRunner.ts';

const require = createRequire(import.meta.url);

test('stripAnsi removes CSI, OSC, and simple ESC sequences', () => {
  const raw = '\x1b[?9001h\x1b]0;PowerShell\x07\x1b[93mPS D:\\Work> \x1b[m';
  assert.equal(stripAnsi(raw), 'PS D:\\Work> ');
});

test('isAtShellPrompt recognizes PowerShell, cmd, and Unix prompts', () => {
  assert.equal(isAtShellPrompt('some output\r\nPS D:\\C++ Programming> ', 'powershell'), true);
  assert.equal(isAtShellPrompt('PS C:\\Users\\dev> ', 'pwsh'), true);
  assert.equal(isAtShellPrompt('Enter Your Name: ', 'powershell'), false);
  assert.equal(isAtShellPrompt('D:\\Work\\app>', 'cmd'), true);
  assert.equal(isAtShellPrompt('user@host:~/app$ ', 'bash'), true);
  assert.equal(isAtShellPrompt('Enter value: ', 'bash'), false);
});

test('updateInputTracking ignores focus reports and tracks uncommitted input', () => {
  const state = { hasUncommittedInput: false, commandInFlight: false };
  assert.equal(isTerminalControlReply('\x1b[I'), true);
  assert.equal(isTerminalControlReply('\x1b[O'), true);

  updateInputTracking(state, '\x1b[I');
  assert.equal(state.hasUncommittedInput, false);

  updateInputTracking(state, 'abc');
  assert.equal(state.hasUncommittedInput, true);

  updateInputTracking(state, '\r');
  assert.equal(state.hasUncommittedInput, false);
  assert.equal(state.commandInFlight, true);
});

test('parseChildPidList parses integer PIDs and excludes parent', () => {
  assert.deepEqual(parseChildPidList('1234\r\n5678\r\nnot-a-pid\r\n', 1234), [5678]);
});

test('prepareAndRunPtyCommand runs immediately when shell is idle at prompt', async () => {
  const writes: string[] = [];
  let nowMs = 1000;
  const state: PtyRunState = {
    pid: 100,
    shell: 'powershell',
    ready: true,
    outputTail: 'PS D:\\Work> ',
    lastDataAt: 900,
    hasUncommittedInput: false,
    commandInFlight: false,
  };
  const adapter: PtyRunAdapter = {
    platform: 'win32',
    waitUntilReady: async () => undefined,
    getChildPids: async () => [],
    killChildTree: async () => {
      throw new Error('should not kill when idle');
    },
    write: (data) => writes.push(data),
    sleep: async (ms) => {
      nowMs += ms;
    },
    now: () => nowMs,
  };

  const result = await prepareAndRunPtyCommand(state, adapter, 'cmd /c "test.cmd"');
  assert.deepEqual(result, { ok: true, interrupted: false });
  assert.deepEqual(writes, ['cmd /c "test.cmd"\r']);
});

test('prepareAndRunPtyCommand kills active child process before writing new command', async () => {
  const writes: string[] = [];
  const killed: number[] = [];
  let children = [2001];
  let nowMs = 1000;
  const state: PtyRunState = {
    pid: 100,
    shell: 'powershell',
    ready: true,
    outputTail: 'Enter Your Name: ',
    lastDataAt: 950,
    hasUncommittedInput: false,
    commandInFlight: true,
  };
  const adapter: PtyRunAdapter = {
    platform: 'win32',
    waitUntilReady: async () => undefined,
    getChildPids: async () => children,
    killChildTree: async (pid) => {
      killed.push(pid);
      children = [];
      state.outputTail = appendOutputTail(state.outputTail, '\r\nPS D:\\Work> ');
      state.lastDataAt = nowMs;
    },
    write: (data) => writes.push(data),
    sleep: async (ms) => {
      nowMs += ms;
    },
    now: () => nowMs,
  };

  const result = await prepareAndRunPtyCommand(state, adapter, 'cmd /c "next.cmd"');
  assert.deepEqual(result, { ok: true, interrupted: true });
  assert.deepEqual(killed, [2001]);
  assert.deepEqual(writes, ['cmd /c "next.cmd"\r']);
});

test('prepareAndRunPtyCommand interrupts shell-builtin prompt and clears uncommitted text', async () => {
  const writes: string[] = [];
  let nowMs = 1000;
  const state: PtyRunState = {
    pid: 100,
    shell: 'powershell',
    ready: true,
    outputTail: 'Prompt: ',
    lastDataAt: 950,
    hasUncommittedInput: true,
    commandInFlight: true,
  };
  const adapter: PtyRunAdapter = {
    platform: 'win32',
    waitUntilReady: async () => undefined,
    getChildPids: async () => [],
    killChildTree: async () => undefined,
    write: (data) => {
      writes.push(data);
      if (data === '\x03') {
        state.outputTail = appendOutputTail(state.outputTail, '^C\r\nPS D:\\Work> ');
        state.lastDataAt = nowMs;
      }
    },
    sleep: async (ms) => {
      nowMs += ms;
    },
    now: () => nowMs,
  };

  const result = await prepareAndRunPtyCommand(state, adapter, 'python "app.py"');
  assert.deepEqual(result, { ok: true, interrupted: true });
  assert.equal(writes[0], '\x03');
  assert.equal(writes[writes.length - 1], 'python "app.py"\r');
});

test('real ConPTY interrupts blocking cmd /c stdin program cleanly before running next command', { timeout: 25_000 }, async (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows ConPTY batch test only runs on Windows');
    return;
  }
  let pty: {
    spawn(
      file: string,
      args: string[],
      opts: Record<string, unknown>,
    ): {
      pid: number;
      onData(cb: (chunk: string) => void): void;
      onExit(cb: (ev: { exitCode: number }) => void): void;
      write(data: string): void;
      kill(): void;
    };
  };
  try {
    pty = require('@homebridge/node-pty-prebuilt-multiarch') as typeof pty;
  } catch (error) {
    t.skip(`PTY prebuild unavailable: ${(error as Error).message}`);
    return;
  }

  const tempCmd = path.join(os.tmpdir(), `him-test-blocking-${Date.now()}.cmd`);
  // Use PowerShell Read-Host inside cmd /c so no external runtime like Python is required.
  fs.writeFileSync(
    tempCmd,
    '@echo off\r\npowershell -NoProfile -Command "$n = Read-Host \'Enter Name\'; Write-Output (\'SWALLOWED:\' + $n)"\r\n',
    'utf8',
  );

  const shell = pty.spawn('powershell.exe', ['-NoLogo'], {
    cols: 100,
    rows: 24,
    cwd: process.cwd(),
    env: { ...process.env } as Record<string, string>,
    useConpty: true,
  });

  const state: PtyRunState = {
    pid: shell.pid,
    shell: 'powershell',
    ready: false,
    outputTail: '',
    lastDataAt: Date.now(),
    hasUncommittedInput: false,
    commandInFlight: false,
  };

  let fullOutput = '';
  let markReady!: () => void;
  const readyPromise = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  shell.onData((chunk) => {
    fullOutput += chunk;
    if (shell.pid) state.pid = shell.pid;
    state.lastDataAt = Date.now();
    state.outputTail = appendOutputTail(state.outputTail, chunk);
    if (!state.ready && isAtShellPrompt(state.outputTail, state.shell)) {
      state.ready = true;
      markReady();
    }
  });

  const getChildPids = (parentPid: number): Promise<number[]> =>
    new Promise((resolve) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Get-CimInstance Win32_Process -Filter "ParentProcessId=${parentPid}" | ForEach-Object { $_.ProcessId }`,
        ],
        { windowsHide: true, timeout: 2500 },
        (err, stdout) => resolve(err ? [] : parseChildPidList(stdout, parentPid)),
      );
    });

  const killChildTree = (pid: number): Promise<void> =>
    new Promise((resolve) => {
      execFile('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, () =>
        resolve(),
      );
    });

  const adapter: PtyRunAdapter = {
    platform: 'win32',
    getPid: () => shell.pid || state.pid,
    waitUntilReady: () => readyPromise,
    getChildPids,
    killChildTree,
    write: (data) => shell.write(data),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
  };

  try {
    const first = await prepareAndRunPtyCommand(state, adapter, `cmd /c "${tempCmd}"`);
    assert.equal(first.ok, true);

    // Wait until the inner Read-Host prompt appears and is blocking on stdin.
    const promptDeadline = Date.now() + 8000;
    while (Date.now() < promptDeadline && !stripAnsi(fullOutput).includes('Enter Name:')) {
      await adapter.sleep(50);
    }
    assert.match(stripAnsi(fullOutput), /Enter Name:/);

    const second = await prepareAndRunPtyCommand(state, adapter, 'Write-Output "SECOND_RUN_CLEAN"');
    assert.deepEqual(second, { ok: true, interrupted: true });

    const doneDeadline = Date.now() + 6000;
    while (
      Date.now() < doneDeadline &&
      !stripAnsi(fullOutput).includes('SECOND_RUN_CLEAN')
    ) {
      await adapter.sleep(50);
    }

    const clean = stripAnsi(fullOutput);
    assert.match(clean, /SECOND_RUN_CLEAN/);
    assert.doesNotMatch(clean, /SWALLOWED:/);
    assert.doesNotMatch(clean, /Terminate batch job/);
  } finally {
    try {
      shell.kill();
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(tempCmd);
    } catch {
      // ignore
    }
  }
});
