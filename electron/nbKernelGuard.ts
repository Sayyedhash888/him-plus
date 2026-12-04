/**
 * Pure (electron-free) guards for notebook kernel selection and for running
 * the fixed discovery commands. Kept free of `electron` imports so it can be
 * unit-tested under plain Node.
 */

const PYTHON_EXECUTABLE_BASENAMES = new Set(['python', 'python.exe', 'python3', 'python3.exe']);

/** Characters that change meaning inside a cmd.exe / POSIX shell command line. */
const SHELL_METACHARACTERS = /["'`&|<>^%!$\n\r]/;

const IS_WINDOWS = process.platform === 'win32';

function basenameOf(value: string): string {
  const segments = value.split(/[\\/]+/);
  return segments[segments.length - 1] ?? '';
}

function normalizeForWindowsCompare(value: string): string {
  return value.replaceAll('\\', '/').toLowerCase();
}

/**
 * True when the last path segment names a Python interpreter
 * (`python`, `python.exe`, `python3`, `python3.exe`).
 */
export function isPythonExecutableBasename(pythonPath: unknown): boolean {
  if (typeof pythonPath !== 'string') return false;
  const trimmed = pythonPath.trim();
  if (!trimmed) return false;
  const base = basenameOf(trimmed);
  if (!base) return false;
  return PYTHON_EXECUTABLE_BASENAMES.has(base.toLowerCase());
}

/**
 * True when `pythonPath` is a Python interpreter that HIM+ itself discovered.
 * Discovery is mandatory: the basename rule alone never allows a path.
 */
export function isAllowedKernelPath(pythonPath: unknown, discovered: Iterable<string>): boolean {
  if (typeof pythonPath !== 'string') return false;
  const candidate = pythonPath.trim();
  if (!candidate) return false;
  if (!isPythonExecutableBasename(candidate)) return false;
  if (!discovered || typeof (discovered as Iterable<string>)[Symbol.iterator] !== 'function') {
    return false;
  }
  for (const entry of discovered) {
    if (typeof entry !== 'string') continue;
    const known = entry.trim();
    if (!known) continue;
    if (known === candidate) return true;
    // Windows paths are case- and separator-insensitive; POSIX paths are not.
    if (IS_WINDOWS && normalizeForWindowsCompare(known) === normalizeForWindowsCompare(candidate)) {
      return true;
    }
  }
  return false;
}

export interface FixedCommandInvocation {
  file: string;
  args: string[];
  windowsVerbatimArguments: boolean;
}

/**
 * Builds an invocation for a FIXED (never user-controlled) command.
 *
 * On Windows `conda` / `jupyter` frequently resolve to a `.bat` / `.cmd` shim,
 * which cannot be spawned directly (EINVAL on Node >= 18.20, ENOENT when only
 * the bare name is given). Running the fixed command line through `cmd.exe`
 * makes those shims work without `shell: true`. Anything containing shell
 * metacharacters is refused outright so no caller can smuggle in a second
 * command.
 */
export function buildFixedCommandInvocation(
  command: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): FixedCommandInvocation {
  if (typeof command !== 'string' || !command.trim()) {
    throw new Error('A fixed command invocation needs a non-empty command name.');
  }
  const argv = Array.isArray(args) ? [...args] : [];
  const unsafe = [command, ...argv].find(
    (value) => typeof value !== 'string' || SHELL_METACHARACTERS.test(value),
  );
  if (unsafe !== undefined) {
    throw new Error(
      'Refusing to build a shell command line with metacharacters; only fixed commands are allowed.',
    );
  }
  if (platform !== 'win32') {
    return { file: command, args: argv, windowsVerbatimArguments: false };
  }
  const quoteIfSpaced = (value: string) => (/\s/.test(value) ? `"${value}"` : value);
  const commandLine = [quoteIfSpaced(command), ...argv.map(quoteIfSpaced)].join(' ');
  return {
    file: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}
