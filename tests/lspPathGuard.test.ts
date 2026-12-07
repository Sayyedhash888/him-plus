import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertLspPathInsideWorkspace,
  isPathInsideWorkspace,
} from '../electron/lspPathGuard.ts';

test('a path inside the workspace is accepted', () => {
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo/src/main.ts'), true);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo/main.ts'), true);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo/a/b/c/d.ts'), true);
});

test('a path that differs only by case is accepted on Windows-style paths', () => {
  assert.equal(isPathInsideWorkspace('D:/Repo', 'd:/repo/src/main.ts'), true);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/REPO/SRC/Main.TS'), true);
});

test('backslash separators are accepted', () => {
  assert.equal(isPathInsideWorkspace('D:\\repo', 'D:\\repo\\src\\main.ts'), true);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:\\repo\\src\\main.ts'), true);
});

test('a workspace root with a trailing slash is accepted', () => {
  assert.equal(isPathInsideWorkspace('D:/repo/', 'D:/repo/src/main.ts'), true);
});

test('an absolute path outside the workspace is rejected', () => {
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/Windows/System32/drivers/etc/hosts'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', 'C:/Users/dev/.ssh/id_rsa'), false);
  assert.equal(isPathInsideWorkspace('/home/dev/repo', '/etc/passwd'), false);
});

test('a .. traversal out of the workspace is rejected', () => {
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo/../secrets.txt'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo/src/../../secrets.txt'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', '../secrets.txt'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:\\repo\\..\\secrets.txt'), false);
});

test('a sibling directory that only shares a name prefix is rejected', () => {
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo-other/src/main.ts'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo-other'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repository/main.ts'), false);
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/REPO-OTHER/main.ts'), false);
  assert.equal(isPathInsideWorkspace('/home/dev/repo', '/home/dev/repo-other/main.ts'), false);
});

test('POSIX paths stay case-sensitive', () => {
  assert.equal(isPathInsideWorkspace('/home/dev/repo', '/home/dev/repo/src/a.ts'), true);
  assert.equal(isPathInsideWorkspace('/home/dev/repo', '/home/dev/REPO/src/a.ts'), false);
});

test('nothing is accepted when no workspace root is open', () => {
  assert.equal(isPathInsideWorkspace('', 'D:/repo/src/main.ts'), false);
  assert.equal(isPathInsideWorkspace('   ', 'D:/repo/src/main.ts'), false);
  assert.equal(isPathInsideWorkspace(undefined as unknown as string, 'D:/repo/a.ts'), false);
});

test('an empty or non-string candidate is rejected', () => {
  assert.equal(isPathInsideWorkspace('D:/repo', ''), false);
  assert.equal(isPathInsideWorkspace('D:/repo', '   '), false);
  assert.equal(isPathInsideWorkspace('D:/repo', null as unknown as string), false);
});

test('a path containing a NUL byte is rejected', () => {
  assert.equal(isPathInsideWorkspace('D:/repo', 'D:/repo/src\u0000/main.ts'), false);
});

test('assertLspPathInsideWorkspace passes a legitimate path through untouched', () => {
  assert.doesNotThrow(() => assertLspPathInsideWorkspace('D:/repo', 'D:/repo/src/main.ts'));
  assert.doesNotThrow(() => assertLspPathInsideWorkspace('D:/repo', 'd:/REPO/src/main.ts'));
});

test('assertLspPathInsideWorkspace throws a clear error for an outside path', () => {
  assert.throws(
    () => assertLspPathInsideWorkspace('D:/repo', 'D:/repo-other/src/main.ts'),
    /outside the workspace/i,
  );
  assert.throws(
    () => assertLspPathInsideWorkspace('D:/repo', 'D:/repo/../secrets.txt'),
    /outside the workspace/i,
  );
  assert.throws(() => assertLspPathInsideWorkspace('', 'D:/repo/a.ts'), /workspace root/i);
  assert.throws(() => assertLspPathInsideWorkspace('D:/repo', ''), /document path is required/i);
});

/**
 * electron/lsp.ts cannot be imported under plain Node (top-level
 * `import { app, ipcMain } from 'electron'`), so this pins the wiring at
 * source level: ensureDocumentOpen used fs.statSync / fs.readFileSync with no
 * containment check at all.
 */
const electronDir = path.join(import.meta.dirname, '..', 'electron');

test('lsp.ts reads documents asynchronously and only after the containment check', () => {
  const source = fs
    .readFileSync(path.join(electronDir, 'lsp.ts'), 'utf8')
    .replaceAll('\r\n', '\n');
  const fn = /async function ensureDocumentOpen[\s\S]*?\n}\n/.exec(source)?.[0] ?? '';
  assert.ok(fn, 'could not locate ensureDocumentOpen in lsp.ts');

  assert.doesNotMatch(fn, /statSync|readFileSync/, 'ensureDocumentOpen must not block the main process');
  assert.match(fn, /await\s+\w+\.stat\(/, 'ensureDocumentOpen must stat asynchronously');
  assert.match(fn, /await\s+\w+\.readFile\(/, 'ensureDocumentOpen must read asynchronously');

  const guard = fn.indexOf('assertLspPathInsideWorkspace');
  const read = fn.indexOf('.readFile(');
  assert.ok(
    guard > -1 && read > guard,
    'the containment check must run before the file is read',
  );
});
