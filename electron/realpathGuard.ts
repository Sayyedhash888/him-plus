import fsSync from 'node:fs';
import path from 'node:path';

/**
 * Realpath-based workspace containment.
 *
 * The lexical guards (`path.relative` on unresolved paths) are not enough on
 * their own: a symlink or directory junction inside the workspace pointing
 * outside it lets reads and writes escape while every string check still
 * passes. These helpers resolve the filesystem's own view of both the root and
 * the target before comparing them, so link-based escapes are rejected.
 *
 * Kept free of Electron imports so it runs under plain `node --test`.
 */

/** Resolve symlinks/junctions, tolerating a target that does not exist yet. */
export function realpathAllowMissing(target: string): string {
  const absolute = path.resolve(target);
  try {
    return fsSync.realpathSync.native(absolute);
  } catch {
    // The target itself is missing (new file) or unreadable; resolve the
    // nearest existing ancestor instead and re-join the remaining segments.
  }
  const missing: string[] = [];
  let current = absolute;
  for (let depth = 0; depth < 128; depth += 1) {
    const parent = path.dirname(current);
    if (parent === current) return absolute; // Nothing exists up to the root.
    missing.unshift(path.basename(current));
    current = parent;
    try {
      const realAncestor = fsSync.realpathSync.native(current);
      return path.join(realAncestor, ...missing);
    } catch {
      // Keep walking up until an ancestor resolves.
    }
  }
  return absolute;
}

/** Case-insensitive on Windows, where the filesystem is case-insensitive too. */
export function isPathInside(root: string, target: string): boolean {
  const fold = (value: string) =>
    process.platform === 'win32' ? value.toLowerCase() : value;
  const relative = path.relative(fold(path.resolve(root)), fold(path.resolve(target)));
  if (relative === '') return true;
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * Resolve `target` against `root` and verify the *real* location is contained.
 * Returns the real absolute path to use for I/O. Throws `message` (or a default
 * error) when the target escapes, including through a symlink or junction.
 */
export function resolveContainedReal(root: string, target: string, message?: string): string {
  const absolute = path.isAbsolute(target) ? path.resolve(target) : path.resolve(root, target);
  const realRoot = realpathAllowMissing(root);
  const realTarget = realpathAllowMissing(absolute);
  if (!isPathInside(realRoot, realTarget)) {
    throw new Error(message || `Access outside the workspace is blocked: ${absolute}`);
  }
  return realTarget;
}
