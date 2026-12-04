/**
 * Per-file write leases for concurrent agent sessions.
 *
 * Multiple Mission Control sessions can run concurrently in the same workspace.
 * Serialising file-mutating operations (`write_file`, `apply_patch`,
 * `delete_path`, `move_path`) per normalised path prevents read-modify-write
 * races without blocking unrelated files or read-only tools.
 */

const tailByPath = new Map<string, Promise<void>>();

function normalizeLeaseKey(absPath: string): string {
  return absPath.replaceAll('\\', '/').toLowerCase();
}

function waitForTurn(prev: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return prev;
  if (signal.aborted) return Promise.reject(new Error('Aborted while waiting for file lease.'));
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(new Error('Aborted while waiting for file lease.'));
    signal.addEventListener('abort', onAbort, { once: true });
    prev.then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
    );
  });
}

export async function withFileLease<T>(
  paths: string | string[],
  signal: AbortSignal | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const list = Array.isArray(paths) ? paths : [paths];
  // Sort unique normalised keys so multi-path operations (e.g. move_path)
  // always acquire leases in a deterministic global order and never deadlock.
  const keys = [...new Set(list.map(normalizeLeaseKey))].sort();
  if (keys.length === 0) return fn();

  const releases: Array<() => void> = [];
  const acquired: Array<{ key: string; mine: Promise<void> }> = [];

  try {
    for (const key of keys) {
      const prev = tailByPath.get(key) ?? Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((resolve) => {
        release = resolve;
      });
      const nextTail = prev.then(
        () => mine,
        () => mine,
      );
      tailByPath.set(key, nextTail);
      releases.push(release);
      acquired.push({ key, mine: nextTail });
      await waitForTurn(prev, signal);
    }
    return await fn();
  } finally {
    for (let i = releases.length - 1; i >= 0; i -= 1) {
      releases[i]();
    }
    for (const item of acquired) {
      if (tailByPath.get(item.key) === item.mine) {
        // Clean up once our promise settles so the map never grows unboundedly.
        void item.mine.then(() => {
          if (tailByPath.get(item.key) === item.mine) {
            tailByPath.delete(item.key);
          }
        });
      }
    }
  }
}
