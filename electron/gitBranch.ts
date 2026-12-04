/**
 * Branch-name validation for git operations driven from the renderer.
 *
 * Kept apart from the Electron registrar in `git.ts` so the rules can be
 * tested without an Electron runtime.
 */
export function validateBranchName(raw: string): string {
  if (typeof raw !== 'string') throw new Error('Invalid branch name.');
  const name = raw.trim();
  const invalid =
    !name ||
    !/^[A-Za-z0-9._/-]+$/.test(name) ||
    // A leading dash makes git read the name as an option: `git checkout -f`
    // would discard every uncommitted change instead of switching branches.
    name.startsWith('-') ||
    name.startsWith('/') ||
    name.endsWith('/') ||
    name.endsWith('.') ||
    name.endsWith('.lock') ||
    name.includes('..') ||
    name.includes('//') ||
    name === '@';
  if (invalid) throw new Error('Invalid branch name.');
  return name;
}
