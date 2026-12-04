import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBranchName } from '../electron/gitBranch.ts';

/**
 * Branch names arrive over IPC from the renderer and are passed to git as
 * arguments. A name that git would read as an option (`-f`, `--detach`) turns a
 * branch switch into a destructive operation, so the validator has to reject
 * them before they reach argv.
 */

test('accepts ordinary branch names', () => {
  assert.equal(validateBranchName('main'), 'main');
  assert.equal(validateBranchName('feature/login'), 'feature/login');
  assert.equal(validateBranchName('release-1.2'), 'release-1.2');
  assert.equal(validateBranchName('user/has.dots'), 'user/has.dots');
  assert.equal(validateBranchName('  padded  '), 'padded');
});

test('rejects names git would parse as options', () => {
  assert.throws(() => validateBranchName('-f'), /invalid branch name/i);
  assert.throws(() => validateBranchName('--detach'), /invalid branch name/i);
  assert.throws(() => validateBranchName('--force'), /invalid branch name/i);
  assert.throws(() => validateBranchName('-'), /invalid branch name/i);
  assert.throws(() => validateBranchName(' -f'), /invalid branch name/i);
});

test('rejects malformed refs', () => {
  assert.throws(() => validateBranchName(''), /invalid branch name/i);
  assert.throws(() => validateBranchName('   '), /invalid branch name/i);
  assert.throws(() => validateBranchName('a..b'), /invalid branch name/i);
  assert.throws(() => validateBranchName('/leading'), /invalid branch name/i);
  assert.throws(() => validateBranchName('trailing/'), /invalid branch name/i);
  assert.throws(() => validateBranchName('double//slash'), /invalid branch name/i);
  assert.throws(() => validateBranchName('ends.lock'), /invalid branch name/i);
  assert.throws(() => validateBranchName('ends.'), /invalid branch name/i);
  assert.throws(() => validateBranchName('has space'), /invalid branch name/i);
  assert.throws(() => validateBranchName('has~tilde'), /invalid branch name/i);
  assert.throws(() => validateBranchName('has:colon'), /invalid branch name/i);
  assert.throws(() => validateBranchName('has*star'), /invalid branch name/i);
  assert.throws(() => validateBranchName('has\\backslash'), /invalid branch name/i);
  assert.throws(() => validateBranchName('@'), /invalid branch name/i);
});

test('rejects non-string input from the IPC boundary', () => {
  assert.throws(() => validateBranchName(undefined as unknown as string), /invalid branch name/i);
  assert.throws(() => validateBranchName(null as unknown as string), /invalid branch name/i);
  assert.throws(() => validateBranchName(42 as unknown as string), /invalid branch name/i);
  assert.throws(() => validateBranchName({} as unknown as string), /invalid branch name/i);
});
