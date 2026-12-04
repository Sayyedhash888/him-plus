/**
 * Pure (electron-free) policy for how HIM+ invokes git. Kept free of `electron`
 * imports so it can be unit-tested under plain Node.
 */

export const GIT_LOCAL_TIMEOUT_MS = 20_000;

/**
 * Pull, push, fetch and clone move data over the network, so they must not
 * share the short local timeout — killing a transfer halfway leaves the user
 * with a failed operation and no way to tell it apart from a real error.
 */
export const GIT_NETWORK_TIMEOUT_MS = 300_000;

const NETWORK_SUBCOMMANDS = new Set(['pull', 'push', 'fetch', 'clone']);

/** The first argument git would treat as a subcommand, skipping global options. */
function firstSubcommand(args: readonly string[]): string {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (typeof arg !== 'string') continue;
    // `-C <dir>` and `-c <name=value>` consume the next argument.
    if (arg === '-C' || arg === '-c') {
      index += 1;
      continue;
    }
    if (arg.startsWith('-')) continue;
    return arg;
  }
  return '';
}

/** Returns the exec timeout for a git invocation. */
export function gitTimeoutFor(args: readonly string[]): number {
  return NETWORK_SUBCOMMANDS.has(firstSubcommand(args)) ? GIT_NETWORK_TIMEOUT_MS : GIT_LOCAL_TIMEOUT_MS;
}

/**
 * Builds the argument list for `git stash push`.
 *
 * The message is attached with `--message=` so a value git could read as an
 * option (for example `--include-untracked`) stays a message, and a non-string
 * from the renderer is ignored rather than throwing at the IPC boundary.
 */
export function buildStashArgs(message?: unknown): string[] {
  const text = typeof message === 'string' ? message.trim() : '';
  return text ? ['stash', 'push', `--message=${text}`] : ['stash', 'push'];
}

export interface GitFailureContext {
  stderr?: string;
  killed?: boolean;
}

/** Extra guidance appended to a failed git command's error message. */
export function gitFailureHint(context: GitFailureContext): string {
  const stderr = typeof context?.stderr === 'string' ? context.stderr : '';
  if (context?.killed === true) {
    return 'The command was stopped by its time limit, so a large transfer may simply have needed more time.';
  }
  if (
    /could not read (Username|Password)|terminal prompts disabled|Authentication failed|Invalid username or password/i.test(
      stderr,
    )
  ) {
    return 'HIM+ runs git without an interactive prompt, so it cannot ask for credentials. Use a credential manager, an SSH remote, or a token in the remote URL.';
  }
  if (/Permission denied \(publickey\)/i.test(stderr)) {
    return 'The SSH key was rejected. Check that the key is loaded and that the remote URL is correct.';
  }
  return '';
}
