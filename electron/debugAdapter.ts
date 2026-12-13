/**
 * Debug-adapter selection policy.
 *
 * Kept apart from the Electron registrar in `debug.ts` so the rules can be
 * tested without an Electron runtime. The resolver is pure: it never spawns
 * anything, it only decides which DAP adapter a file needs — and it refuses
 * before `spawn` when the adapter binary is not on PATH, because an unhandled
 * `error` event on a ChildProcess is an uncaught exception that would take the
 * whole main process down.
 */

export interface DebugAdapterLaunchConfig {
  name?: string;
  type?: string;
  request?: string;
  program?: string;
  cwd?: string;
  args?: string[];
  env?: Record<string, string>;
  adapterCommand?: string;
  adapterArgs?: string[];
  justMyCode?: boolean;
}

export interface ResolveDebugAdapterInput {
  ext: string;
  launchCfg?: DebugAdapterLaunchConfig | null;
  pythonAvailable: boolean;
  commandOnPath: (cmd: string) => boolean;
}

export interface ResolvedDebugAdapter {
  adapterId: string;
  adapterLabel: string;
  spawnCmd: string;
  spawnArgs: string[];
  installHint: string;
}

export type ResolveDebugAdapterResult = ResolvedDebugAdapter | { error: string };

const PYTHON_MISSING_ERROR =
  'Python is not on PATH. Install Python and debugpy (pip install debugpy) to debug.';

/** Shown when a debug session is requested with no file open. */
export const NO_ACTIVE_FILE_ERROR = 'Open a file before starting a debug session.';

export function resolveDebugAdapter(
  input: ResolveDebugAdapterInput,
): ResolveDebugAdapterResult {
  const { ext, launchCfg, pythonAvailable, commandOnPath } = input;

  let adapterId = 'python';
  let adapterLabel = 'debugpy';
  let spawnCmd = 'python';
  let spawnArgs = ['-Xfrozen_modules=off', '-m', 'debugpy.adapter'];
  let installHint = 'install the adapter with "pip install debugpy".';

  if (launchCfg?.adapterCommand) {
    adapterId = launchCfg.type || 'custom';
    adapterLabel = launchCfg.name || launchCfg.adapterCommand;
    spawnCmd = launchCfg.adapterCommand;
    spawnArgs = Array.isArray(launchCfg.adapterArgs) ? launchCfg.adapterArgs : [];
    installHint = `ensure "${spawnCmd}" is installed and on PATH.`;
    // A custom adapter command used to be spawned without any PATH check; if it
    // is missing, Node emits an unhandled 'error' event that kills the app.
    if (!commandOnPath(spawnCmd)) {
      return { error: `Debug adapter "${spawnCmd}" is not on PATH — ${installHint}` };
    }
  } else if (ext === '.py') {
    // The Python probe only gates the debugpy path; every other adapter must
    // stay usable on a machine without Python.
    if (!pythonAvailable) {
      return { error: PYTHON_MISSING_ERROR };
    }
  } else if (ext === '.go') {
    adapterId = 'go';
    adapterLabel = 'delve';
    spawnCmd = 'dlv';
    spawnArgs = ['dap'];
    installHint = 'install Delve with "go install github.com/go-delve/delve/cmd/dlv@latest".';
    if (!commandOnPath('dlv')) {
      return { error: `Delve (dlv) is not on PATH — ${installHint}` };
    }
  } else if (ext === '.c' || ext === '.cpp') {
    if (commandOnPath('codelldb')) {
      adapterId = 'lldb';
      adapterLabel = 'codelldb';
      spawnCmd = 'codelldb';
      spawnArgs = [];
      installHint = 'install codelldb on PATH or configure .him/launch.json.';
    } else if (commandOnPath('gdb')) {
      adapterId = 'gdb';
      adapterLabel = 'gdb';
      spawnCmd = 'gdb';
      spawnArgs = ['-q', '-i=dap'];
      installHint = 'install gdb (MinGW/MSYS2) or codelldb on PATH, or configure .him/launch.json.';
    } else {
      return {
        error:
          'Neither codelldb nor gdb is on PATH — install gdb (MinGW/MSYS2) or codelldb on PATH, or configure .him/launch.json.',
      };
    }
  } else if (ext === '.rs') {
    adapterId = 'lldb';
    adapterLabel = 'codelldb';
    spawnCmd = 'codelldb';
    spawnArgs = [];
    installHint = 'install codelldb on PATH or configure .him/launch.json.';
    if (!commandOnPath('codelldb')) {
      return { error: `codelldb is not on PATH — ${installHint}` };
    }
  } else {
    return {
      error: `No built-in DAP preset for "${ext || 'this file'}". Supported: .py (debugpy), .go (dlv), .c/.cpp (gdb/codelldb), .rs (codelldb), or custom .him/launch.json.`,
    };
  }

  return { adapterId, adapterLabel, spawnCmd, spawnArgs, installHint };
}
