import { ipcMain } from 'electron';
import type { WebContents } from 'electron';
import { execFile, spawnSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { PtyCreateResult, PtyDataEvent, PtyRunResult } from '../shared/types';
import {
  appendOutputTail,
  isAtShellPrompt,
  parseChildPidList,
  prepareAndRunPtyCommand,
  updateInputTracking,
  type PtyRunState,
} from './ptyRunner';

/**
 * Real PTY terminals backed by @homebridge/node-pty-prebuilt-multiarch.
 *
 * The package is loaded through require() (native .node binaries are shipped in
 * its prebuilds/ folder and copied into resources/app/node_modules at package
 * time), so Electron main must keep the import external to esbuild.
 */

interface PtySession extends PtyRunState {
  id: string;
  pty: PtyLike;
  cwd: string;
  shell: string;
  sender: WebContents;
  readyWaiters: Array<() => void>;
  readyTimer?: ReturnType<typeof setTimeout>;
  runLock: Promise<void>;
}

interface PtyLike {
  readonly pid?: number;
  onData(listener: (chunk: string) => void): { dispose(): void };
  onExit(listener: (event: { exitCode: number }) => void): { dispose(): void };
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

interface PtyModule {
  spawn(
    file: string,
    args: string[],
    options: {
      name?: string;
      cols?: number;
      rows?: number;
      cwd?: string;
      env?: Record<string, string>;
      useConpty?: boolean;
    },
  ): PtyLike;
}

const require = createRequire(__filename);
let ptyModule: PtyModule | null = null;
let ptyLoadError: string | null = null;
const sessions = new Map<string, PtySession>();

function loadPty(): PtyModule {
  if (ptyModule) return ptyModule;
  if (ptyLoadError) throw new Error(ptyLoadError);
  try {
    ptyModule = require('@homebridge/node-pty-prebuilt-multiarch') as PtyModule;
    return ptyModule;
  } catch (error) {
    ptyLoadError = `PTY support is unavailable: ${(error as Error).message}`;
    throw new Error(ptyLoadError);
  }
}

function commandExists(command: string): boolean {
  try {
    const probe = process.platform === 'win32' ? 'where.exe' : 'which';
    const result = spawnSync(probe, [command], { windowsHide: true, stdio: 'ignore' });
    return result.status === 0;
  } catch {
    return false;
  }
}

interface ShellSpec {
  command: string;
  args: string[];
  label: string;
}

export function resolveShell(): ShellSpec {
  if (process.platform === 'win32') {
    if (commandExists('pwsh')) return { command: 'pwsh.exe', args: ['-NoLogo'], label: 'pwsh' };
    if (commandExists('powershell')) {
      return { command: 'powershell.exe', args: ['-NoLogo'], label: 'powershell' };
    }
    const comspec = process.env.ComSpec || 'cmd.exe';
    return {
      command: comspec,
      args: [],
      label: path.basename(comspec).replace(/\.exe$/i, ''),
    };
  }
  const shell = process.env.SHELL || '/bin/bash';
  return { command: shell, args: [], label: path.basename(shell) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(Number.isFinite(value) ? value : min)));
}

function sendData(session: PtySession, chunk: string): void {
  if (session.sender.isDestroyed()) return;
  session.sender.send('pty:data', { id: session.id, chunk } satisfies PtyDataEvent);
}

function markReady(session: PtySession): void {
  if (session.ready) return;
  session.ready = true;
  if (session.readyTimer) {
    clearTimeout(session.readyTimer);
    session.readyTimer = undefined;
  }
  const waiters = session.readyWaiters.splice(0);
  for (const resolve of waiters) resolve();
}

function waitUntilReady(session: PtySession): Promise<void> {
  if (session.ready) return Promise.resolve();
  return new Promise((resolve) => {
    session.readyWaiters.push(resolve);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getChildPids(parentPid: number): Promise<number[]> {
  if (!Number.isInteger(parentPid) || parentPid <= 0) return Promise.resolve([]);
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Get-CimInstance Win32_Process -Filter "ParentProcessId=${parentPid}" | ForEach-Object { $_.ProcessId }`,
        ],
        { windowsHide: true, timeout: 2500 },
        (error, stdout) => {
          if (error) {
            resolve([]);
            return;
          }
          resolve(parseChildPidList(stdout, parentPid));
        },
      );
      return;
    }
    execFile('pgrep', ['-P', String(parentPid)], { timeout: 2000 }, (error, stdout) => {
      if (error) {
        resolve([]);
        return;
      }
      resolve(parseChildPidList(stdout, parentPid));
    });
  });
}

function killChildTree(pid: number): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile(
        'taskkill',
        ['/pid', String(pid), '/t', '/f'],
        { windowsHide: true, timeout: 3000 },
        () => resolve(),
      );
      return;
    }
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      resolve();
      return;
    }
    setTimeout(() => {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already exited
      }
      resolve();
    }, 150);
  });
}

export function createPty(
  sender: WebContents,
  cwd: string,
  cols = 120,
  rows = 30,
): PtyCreateResult {
  const pty = loadPty();
  const resolved = path.resolve(cwd || process.env.USERPROFILE || process.cwd());
  const shell = resolveShell();
  const id = `pty-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const child = pty.spawn(shell.command, shell.args, {
    name: 'xterm-256color',
    cols: clamp(cols, 20, 400),
    rows: clamp(rows, 5, 200),
    cwd: resolved,
    env: {
      ...(process.env as Record<string, string>),
      TERM: 'xterm-256color',
      HIM_TERMINAL: '1',
    },
    useConpty: process.platform === 'win32',
  });
  const session: PtySession = {
    id,
    pty: child,
    cwd: resolved,
    shell: shell.label,
    sender,
    pid: child.pid,
    ready: false,
    readyWaiters: [],
    lastDataAt: Date.now(),
    outputTail: '',
    hasUncommittedInput: false,
    commandInFlight: false,
    runLock: Promise.resolve(),
  };
  session.readyTimer = setTimeout(() => markReady(session), 1600);
  sessions.set(id, session);
  child.onData((chunk) => {
    session.pid = child.pid ?? session.pid;
    session.lastDataAt = Date.now();
    session.outputTail = appendOutputTail(session.outputTail, chunk);
    if (!session.ready) {
      if (isAtShellPrompt(session.outputTail, session.shell)) {
        markReady(session);
      } else {
        // If the shell uses a customized prompt, mark ready shortly after initial output.
        if (session.readyTimer) clearTimeout(session.readyTimer);
        session.readyTimer = setTimeout(() => markReady(session), 300);
      }
    } else if (isAtShellPrompt(session.outputTail, session.shell)) {
      session.commandInFlight = false;
    }
    sendData(session, chunk);
  });
  child.onExit(({ exitCode }) => {
    markReady(session);
    sendData(session, `\r\n\x1b[38;2;120;130;150m[process exited with code ${exitCode}]\x1b[0m\r\n`);
    sessions.delete(id);
  });
  sender.once('destroyed', () => disposePty(id));
  return { id, cwd: resolved, shell: shell.label };
}

export function writePty(id: string, data: string): void {
  if (typeof data !== 'string' || !data) return;
  const session = sessions.get(id);
  if (!session) return;
  updateInputTracking(session, data);
  session.pty.write(data);
}

export function interruptPty(id: string): Promise<boolean> {
  const session = sessions.get(id);
  if (!session) return Promise.resolve(false);
  const task = async (): Promise<boolean> => {
    const pid = session.pty.pid ?? session.pid;
    const childPids = pid ? await getChildPids(pid) : [];
    if (childPids.length > 0) {
      await Promise.all(childPids.map((cpid) => killChildTree(cpid)));
      session.commandInFlight = false;
      session.hasUncommittedInput = false;
      return true;
    }
    session.pty.write('\x03');
    session.commandInFlight = false;
    session.hasUncommittedInput = false;
    return false;
  };
  const next = session.runLock.then(task, task);
  session.runLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function runPtyCommand(id: string, command: string): Promise<PtyRunResult> {
  const session = sessions.get(id);
  if (!session || typeof command !== 'string' || !command.trim()) {
    return Promise.resolve({ ok: false, interrupted: false });
  }
  const task = async (): Promise<PtyRunResult> => {
    if (!sessions.has(id)) return { ok: false, interrupted: false };
    session.pid = session.pty.pid ?? session.pid;
    return prepareAndRunPtyCommand(
      session,
      {
        platform: process.platform,
        getPid: () => session.pty.pid || session.pid,
        waitUntilReady: () => waitUntilReady(session),
        getChildPids,
        killChildTree,
        write: (data) => session.pty.write(data),
        sleep,
        now: () => Date.now(),
      },
      command,
    );
  };
  const next = session.runLock.then(task, task);
  session.runLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function resizePty(id: string, cols: number, rows: number): void {
  const session = sessions.get(id);
  if (!session) return;
  try {
    session.pty.resize(clamp(cols, 20, 400), clamp(rows, 5, 200));
  } catch {
    // The process may have exited between a resize event and this call.
  }
}

export function killPty(id: string): void {
  try {
    sessions.get(id)?.pty.kill();
  } catch {
    // already gone
  }
}

export function disposePty(id: string): void {
  const session = sessions.get(id);
  if (!session) return;
  markReady(session);
  sessions.delete(id);
  try {
    session.pty.kill();
  } catch {
    // already gone
  }
}

export function disposeAllPtys(): void {
  for (const id of [...sessions.keys()]) disposePty(id);
}

export function registerPtyIpc(): void {
  ipcMain.handle('pty:create', (event, cwd: string, cols?: number, rows?: number) => {
    try {
      return createPty(event.sender, cwd, cols, rows);
    } catch (error) {
      throw new Error((error as Error).message || 'Could not start a PTY terminal.');
    }
  });
  ipcMain.on('pty:input', (_event, id: string, data: string) => writePty(id, data));
  ipcMain.handle('pty:input', (_event, id: string, data: string) => writePty(id, data));
  ipcMain.handle('pty:runCommand', (_event, id: string, command: string) =>
    runPtyCommand(id, command),
  );
  ipcMain.handle('pty:interrupt', (_event, id: string) => interruptPty(id));
  ipcMain.handle('pty:resize', (_event, id: string, cols: number, rows: number) =>
    resizePty(id, cols, rows),
  );
  ipcMain.handle('pty:kill', (_event, id: string) => killPty(id));
  ipcMain.handle('pty:dispose', (_event, id: string) => disposePty(id));
}
