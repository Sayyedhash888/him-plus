import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEdit,
  changeSize,
  diffLines,
  diffStats,
  locateEdit,
} from '../vscode-extension/src/shared/edits.ts';

test('locates a unique needle and returns offsets in the file coordinates', () => {
  const text = 'const a = 1;\nconst b = 2;\n';
  const located = locateEdit(text, 'const b = 2;');
  assert.ok(located.ok);
  assert.equal(text.slice(located.start, located.end), 'const b = 2;');
});

test('refuses an empty needle so a new-file proposal is explicit', () => {
  assert.deepEqual(locateEdit('anything', ''), { ok: false, reason: 'empty-old', matches: 0 });
});

test('refuses a needle that is not in the file', () => {
  assert.deepEqual(locateEdit('a\nb\n', 'c'), { ok: false, reason: 'not-found', matches: 0 });
});

test('refuses an ambiguous needle rather than guessing which copy was meant', () => {
  const located = locateEdit('x();\ny();\nx();\n', 'x();');
  assert.deepEqual(located, { ok: false, reason: 'ambiguous', matches: 2 });
});

test('a proposal written with LF still matches a CRLF file', () => {
  const text = 'one\r\ntwo\r\nthree\r\n';
  const located = locateEdit(text, 'one\ntwo');
  assert.ok(located.ok);
  assert.equal(text.slice(located.start, located.end), 'one\r\ntwo');
});

test('applying an edit keeps the file line ending style', () => {
  const outcome = applyEdit('one\r\ntwo\r\n', 'two', 'two\nthree');
  assert.ok(outcome.ok);
  assert.equal(outcome.text, 'one\r\ntwo\r\nthree\r\n');
});

test('applying an edit to an LF file does not introduce CRLF', () => {
  const outcome = applyEdit('one\ntwo\n', 'two', 'two\nthree');
  assert.ok(outcome.ok);
  assert.equal(outcome.text, 'one\ntwo\nthree\n');
});

test('an ambiguous proposal is refused by applyEdit too', () => {
  const outcome = applyEdit('x\nx\n', 'x', 'y');
  assert.equal(outcome.ok, false);
});

test('a diff of identical text is empty', () => {
  assert.deepEqual(diffLines('a\nb\n', 'a\nb\n'), []);
});

test('a diff numbers both sides and shows context around the change', () => {
  const before = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].join('\n');
  const after = ['1', '2', '3', '4', 'FIVE', '6', '7', '8', '9'].join('\n');
  const lines = diffLines(before, after, 1);
  assert.equal(lines[0].type, 'ctx');
  assert.equal(lines[0].oldLine, 4);
  assert.deepEqual(
    lines.map((line) => line.type),
    ['ctx', 'del', 'add', 'ctx'],
  );
  assert.equal(lines[1].oldLine, 5);
  assert.equal(lines[2].newLine, 5);
});

test('separate changes get a hunk header between them', () => {
  const before = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].join('\n');
  const after = ['A', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'J'].join('\n');
  const lines = diffLines(before, after, 1);
  assert.ok(lines.some((line) => line.type === 'hunk'));
});

test('diffStats counts only added and removed lines', () => {
  const stats = diffStats(diffLines('a\nb\n', 'a\nc\n'));
  assert.deepEqual(stats, { added: 1, removed: 1 });
});

test('changeSize summarises a proposal without a context window', () => {
  assert.deepEqual(changeSize('a\nb\nc\n', 'a\nb\nc\nd\n'), { added: 1, removed: 0 });
});

test('a very large pair falls back to a whole-file diff instead of hanging', () => {
  const before = Array.from({ length: 3000 }, (_, index) => `old ${index}`).join('\n');
  const after = Array.from({ length: 3000 }, (_, index) => `new ${index}`).join('\n');
  const lines = diffLines(before, after, 0);
  assert.equal(lines.length, 6000);
  assert.equal(lines[0].type, 'del');
});
