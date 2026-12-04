/**
 * Pure (electron-free) containment guard for renderer-supplied LSP document
 * paths. Kept free of `electron` and `fs` imports so it can be unit-tested
 * under plain Node; `lsp.ts` calls it before it touches the disk.
 */

const WINDOWS_DRIVE = /^([a-zA-Z]:)(?=\/|$)/;

function toPosix(value: string): string {
  return value.replaceAll('\\', '/');
}

function isWindowsStyle(value: string): boolean {
  const posix = toPosix(value);
  return WINDOWS_DRIVE.test(posix) || posix.startsWith('//');
}

/**
 * Collapses `.` / `..` segments and separators without touching the host
 * platform, so a Windows-style path is judged the same way on any machine.
 */
function normalizePath(input: string): string {
  const posix = toPosix(input);
  const drive = WINDOWS_DRIVE.exec(posix);
  let prefix = '';
  let rest = posix;
  if (drive) {
    prefix = drive[1].toUpperCase();
    rest = posix.slice(drive[1].length);
  } else if (posix.startsWith('//')) {
    prefix = '//';
    rest = posix.slice(2);
  } else if (posix.startsWith('/')) {
    prefix = '/';
    rest = posix.slice(1);
  }

  const stack: string[] = [];
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') stack.pop();
      else if (!prefix) stack.push('..');
      continue;
    }
    stack.push(part);
  }

  const joined = stack.join('/');
  if (prefix === '/') return `/${joined}`;
  if (prefix === '//') return `//${joined}`;
  if (prefix) return `${prefix}/${joined}`;
  return joined || '.';
}

/**
 * True when `candidate` resolves inside `root`. Windows-style paths compare
 * case-insensitively; POSIX paths stay case-sensitive. A directory that merely
 * shares a name prefix with the root (`D:/repo-other` vs `D:/repo`) is outside.
 *
 * Fails closed: an empty root means nothing is inside it.
 */
export function isPathInsideWorkspace(root: unknown, candidate: unknown): boolean {
  if (typeof root !== 'string' || !root.trim()) return false;
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  if (root.includes('\u0000') || candidate.includes('\u0000')) return false;

  const windows = isWindowsStyle(root) || isWindowsStyle(candidate);
  const fold = (value: string) => (windows ? value.toLowerCase() : value);

  const normalizedRoot = fold(normalizePath(root)).replace(/\/+$/, '');
  const normalizedCandidate = fold(normalizePath(candidate));
  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}/`)
  );
}

/**
 * Throws unless `candidate` resolves inside the workspace root. Called before
 * any stat/read so a renderer-supplied path cannot pull arbitrary files off the
 * disk into the LSP document cache.
 */
export function assertLspPathInsideWorkspace(root: unknown, candidate: unknown): void {
  if (typeof root !== 'string' || !root.trim()) {
    throw new Error(
      'LSP refused the path: no workspace root is open, so no document can be read from disk.',
    );
  }
  if (typeof candidate !== 'string' || !candidate.trim()) {
    throw new Error('LSP refused the path: a document path is required.');
  }
  if (candidate.includes('\u0000')) {
    throw new Error('LSP refused the path: it contains an invalid character.');
  }
  if (!isPathInsideWorkspace(root, candidate)) {
    throw new Error(
      `LSP refused to read "${candidate}": it is outside the workspace root "${root}".`,
    );
  }
}
