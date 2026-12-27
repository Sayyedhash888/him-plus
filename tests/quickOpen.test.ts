import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocation, rankFiles } from '../src/lib/quickOpen.ts';

test('file locations accept Windows separators and default to the first column', () => {
  assert.deepEqual(parseLocation(' .\\src\\main.py:42 '), { text: 'src/main.py', line: 42, column: 1 });
  assert.deepEqual(parseLocation('my file.ts:8:3'), { text: 'my file.ts', line: 8, column: 3 });
  assert.deepEqual(parseLocation('C:\\src\\a.ts'), { text: 'C:/src/a.ts' });
  assert.deepEqual(parseLocation('main.py:0'), { text: 'main.py:0' });
});

test('exact filenames beat folder matches and fuzzy search still works', () => {
  const files = ['main.py/index.ts', 'main.py.bak', 'src/deep/main.py', 'other.ts'];
  assert.equal(rankFiles(files, 'MAIN.PY')[0], 'src/deep/main.py');
  assert.equal(rankFiles(files, 'sdpmy')[0], 'src/deep/main.py');
  assert.deepEqual(rankFiles(files, 'absent'), []);
});

test('large result sets remain available', () => {
  const files = Array.from({ length: 200 }, (_, i) => 'src/test' + i);
  assert.equal(rankFiles(files, 'test').length, files.length);
});
