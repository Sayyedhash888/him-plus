import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isPathInside,
  realpathAllowMissing,
  resolveContainedReal,
} from '../electron/realpathGuard.ts';

const tmp = fsSync.mkdtempSync(path.join(os.tmpdir(), 'him-realpath-'));
const root = path.join(tmp, 'workspace');
const outside = path.join(tmp, 'outside');
fsSync.mkdirSync(path.join(root, 'sub'), { recursive: true });
fsSync.mkdirSync(outside, { recursive: true });
fsSync.writeFileSync(path.join(root, 'sub', 'file.txt'), 'inside');
fsSync.writeFileSync(path.join(outside, 'secret.txt'), 'outside');

after(() => {
  fsSync.rmSync(tmp, { recursive: true, force: true });
});

test('a real file inside the workspace passes and returns its real path', () => {
  const resolved = resolveContainedReal(root, path.join(root, 'sub', 'file.txt'));
  assert.equal(fsSync.readFileSync(resolved, 'utf8'), 'inside');
});

test('relative targets resolve against the workspace root', () => {
  const resolved = resolveContainedReal(root, 'sub/file.txt');
  assert.equal(fsSync.readFileSync(resolved, 'utf8'), 'inside');
});

test('lexical traversal outside the workspace is rejected', () => {
  assert.throws(
    () => resolveContainedReal(root, path.join(root, '..', 'outside', 'secret.txt')),
    /outside the workspace/i,
  );
});

test('a new file inside the workspace passes via its nearest existing ancestor', () => {
  const resolved = resolveContainedReal(root, path.join(root, 'sub', 'brand-new.txt'));
  assert.ok(isPathInside(realpathAllowMissing(root), resolved));
});

test('isPathInside rejects siblings that share a name prefix', () => {
  assert.equal(isPathInside(root, `${root}-evil`), false);
  assert.equal(isPathInside(root, path.join(root, 'sub')), true);
  assert.equal(isPathInside(root, root), true);
});

// Junctions need no elevation on Windows, which is exactly why they are the
// escape vector this guard exists for.
const canLink = (() => {
  try {
    fsSync.symlinkSync(outside, path.join(root, 'escape'), 'junction');
    return true;
  } catch {
    return false;
  }
})();

test('a junction inside the workspace cannot be used to read outside it', (t) => {
  if (!canLink) return t.skip('symlinks/junctions are not permitted in this environment');
  assert.throws(
    () => resolveContainedReal(root, path.join(root, 'escape', 'secret.txt')),
    /outside the workspace/i,
  );
});

test('a junction cannot be used to create a new file outside the workspace', (t) => {
  if (!canLink) return t.skip('symlinks/junctions are not permitted in this environment');
  assert.throws(
    () => resolveContainedReal(root, path.join(root, 'escape', 'new-file.txt')),
    /outside the workspace/i,
  );
});

test('a workspace reached through a junction still works for legitimate files', (t) => {
  if (!canLink) return t.skip('symlinks/junctions are not permitted in this environment');
  const alias = path.join(tmp, 'workspace-alias');
  try {
    fsSync.symlinkSync(root, alias, 'junction');
  } catch {
    return t.skip('could not create the workspace alias junction');
  }
  const resolved = resolveContainedReal(alias, path.join(alias, 'sub', 'file.txt'));
  assert.equal(fsSync.readFileSync(resolved, 'utf8'), 'inside');
});

test('paths differing only by letter case compare like the filesystem does', () => {
  const upper = root.toUpperCase();
  const lower = root.toLowerCase();
  if (process.platform === 'win32') {
    assert.equal(isPathInside(upper, path.join(lower, 'sub')), true);
  } else {
    assert.equal(isPathInside(upper, path.join(lower, 'sub')), false);
  }
});
