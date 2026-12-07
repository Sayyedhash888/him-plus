import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_SEARCH_RESULTS,
  REPLACE_MATCH_LIMIT,
  assertReplaceIsComplete,
  buildMatchPattern,
  clampSearchResults,
  replaceInText,
  uniqueMatchPaths,
} from '../electron/searchReplaceCore.ts';

/**
 * Search matches line-by-line (electron/fsops.ts splits on /\r?\n/ and execs the
 * pattern against each line), so `^` / `$` mean "start / end of a line". The
 * replace used to build its own pattern and run it over the whole file content,
 * where `^` / `$` mean "start / end of the file" unless the `m` flag is set —
 * so a replace silently edited a different set of matches than the search the
 * user was looking at.
 *
 * `searchLines` mirrors the search loop so the parity tests below compare the
 * two against each other rather than against a hand-written expectation.
 */
function searchLines(text: string, pattern: RegExp): number[] {
  const lines = text.split(/\r?\n/);
  const hits: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    pattern.lastIndex = 0;
    if (pattern.exec(lines[i])) hits.push(i + 1);
  }
  return hits;
}

test('an empty query is rejected with a clear error', () => {
  assert.throws(() => buildMatchPattern({ query: '' }), /Search query is required/);
  assert.throws(() => buildMatchPattern({ query: '   ' }), /Search query is required/);
  assert.throws(() => buildMatchPattern({ query: undefined }), /Search query is required/);
  assert.throws(() => buildMatchPattern({ query: 42 as unknown as string }), /Search query is required/);
});

test('an invalid regular expression is rejected with a clear error', () => {
  assert.throws(
    () => buildMatchPattern({ query: 'foo(', regex: true }),
    /Invalid regular expression/,
  );
  assert.throws(
    () => buildMatchPattern({ query: '[a-', regex: true }),
    /Invalid regular expression/,
  );
});

test('a literal query is escaped so metacharacters match literally', () => {
  const pattern = buildMatchPattern({ query: 'a.b' });
  assert.equal(pattern.test('a.b'), true);
  assert.equal(pattern.test('axb'), false);
});

test('case sensitivity is honoured in both directions', () => {
  assert.equal(buildMatchPattern({ query: 'Foo' }).test('foo'), true);
  assert.equal(buildMatchPattern({ query: 'Foo', caseSensitive: true }).test('foo'), false);
  assert.equal(buildMatchPattern({ query: 'Foo', caseSensitive: true }).test('Foo'), true);
});

test('pattern flags are global, plus case-insensitive only when asked', () => {
  assert.equal(buildMatchPattern({ query: 'foo' }).flags, 'gi');
  assert.equal(buildMatchPattern({ query: 'foo', caseSensitive: true }).flags, 'g');
  assert.equal(buildMatchPattern({ query: 'foo', regex: true }).flags, 'gi');
  assert.equal(buildMatchPattern({ query: 'foo', regex: true, caseSensitive: true }).flags, 'g');
});

test('every occurrence on a line is replaced and counted', () => {
  const pattern = buildMatchPattern({ query: 'foo' });
  const result = replaceInText('foo bar foo\nfoo', pattern, 'baz', false);
  assert.equal(result.text, 'baz bar baz\nbaz');
  assert.equal(result.replacements, 3);
  assert.equal(result.changed, true);
});

test('^ anchors to the start of each line, exactly as search reports it', () => {
  const text = 'foo bar\nbar foo\nfoo\nxfoo';
  const pattern = buildMatchPattern({ query: '^foo', regex: true });

  // What the search panel shows the user.
  assert.deepEqual(searchLines(text, pattern), [1, 3]);

  const result = replaceInText(text, pattern, 'FOO', true);
  assert.equal(result.text, 'FOO bar\nbar foo\nFOO\nxfoo');
  assert.equal(result.replacements, 2);
  assert.equal(result.changed, true);
});

test('$ anchors to the end of each line, exactly as search reports it', () => {
  const text = 'foo bar\nbar foo\nfoo\nxfoo';
  const pattern = buildMatchPattern({ query: 'foo$', regex: true });

  assert.deepEqual(searchLines(text, pattern), [2, 3, 4]);

  const result = replaceInText(text, pattern, 'FOO', true);
  assert.equal(result.text, 'foo bar\nbar FOO\nFOO\nxFOO');
  assert.equal(result.replacements, 3);
});

test('a match can never span a line break, so search and replace agree', () => {
  const text = 'alpha\nbeta';
  const pattern = buildMatchPattern({ query: 'alpha.beta', regex: true });

  assert.deepEqual(searchLines(text, pattern), []);

  const result = replaceInText(text, pattern, 'X', true);
  assert.equal(result.text, text);
  assert.equal(result.replacements, 0);
  assert.equal(result.changed, false);
});

test('CRLF line endings are preserved', () => {
  const pattern = buildMatchPattern({ query: 'foo' });
  const result = replaceInText('foo\r\nfoo\r\n', pattern, 'bar', false);
  assert.equal(result.text, 'bar\r\nbar\r\n');
  assert.equal(result.replacements, 2);
});

test('a file with no matches is not reported as changed', () => {
  const pattern = buildMatchPattern({ query: 'needle' });
  const result = replaceInText('haystack\nhaystack', pattern, 'x', false);
  assert.equal(result.text, 'haystack\nhaystack');
  assert.equal(result.replacements, 0);
  assert.equal(result.changed, false);
});

test('a replacement identical to the match is counted but not reported as changed', () => {
  const pattern = buildMatchPattern({ query: 'foo' });
  const result = replaceInText('foo', pattern, 'foo', false);
  assert.equal(result.replacements, 1);
  assert.equal(result.changed, false);
});

test('capture groups are expanded only in regex mode', () => {
  const regexPattern = buildMatchPattern({ query: '(a)(b)', regex: true });
  assert.equal(replaceInText('ab', regexPattern, '$2$1', true).text, 'ba');

  const literalPattern = buildMatchPattern({ query: '(a)(b)' });
  assert.equal(replaceInText('(a)(b)', literalPattern, '$2$1', false).text, '$2$1');
});

test('a non-global pattern still replaces every occurrence', () => {
  const result = replaceInText('foo foo', /foo/, 'bar', false);
  assert.equal(result.text, 'bar bar');
  assert.equal(result.replacements, 2);
});

test('the search result cap is explicit, and the replace limit is above it', () => {
  // searchWorkspace clamps maxResults to 500, which is why the replace's
  // `maxResults: 2000` was a no-op. Replace must scan with its own limit.
  assert.equal(clampSearchResults(2000), MAX_SEARCH_RESULTS);
  assert.equal(clampSearchResults(undefined), 200);
  assert.equal(clampSearchResults(0), 1);
  assert.ok(
    REPLACE_MATCH_LIMIT > MAX_SEARCH_RESULTS,
    'the replace scan must not be capped by the search clamp',
  );
});

test('match paths are de-duplicated in first-seen order', () => {
  const paths = uniqueMatchPaths([
    { path: 'b.ts' },
    { path: 'a.ts' },
    { path: 'b.ts' },
  ]);
  assert.deepEqual(paths, ['b.ts', 'a.ts']);
});

test('a truncated match set throws instead of returning a partial result', () => {
  assert.throws(
    () => assertReplaceIsComplete({ truncated: true }),
    /narrow/i,
    'a truncated scan must fail loudly',
  );
  assert.throws(() => assertReplaceIsComplete({ truncated: true }), /truncated/i);
});

test('a complete match set with no skipped files is accepted', () => {
  assert.doesNotThrow(() => assertReplaceIsComplete({ truncated: false }));
  assert.doesNotThrow(() => assertReplaceIsComplete({ truncated: false, skippedPaths: [] }));
});

test('a file that matched but could not be updated fails loudly', () => {
  assert.throws(
    () => assertReplaceIsComplete({ truncated: false, skippedPaths: ['D:/repo/locked.ts'] }),
    /locked\.ts/,
  );
});

/**
 * The Electron file cannot be imported under plain Node (top-level
 * `import { ipcMain } from 'electron'`), so these pin the wiring at source
 * level: the defect was that replace trusted a clamped, possibly truncated
 * scan and applied its own whole-file regex.
 */
const electronDir = path.join(import.meta.dirname, '..', 'electron');

test('fsops.ts replaceInWorkspace scans with the replace limit and fails loudly', () => {
  const source = fs
    .readFileSync(path.join(electronDir, 'fsops.ts'), 'utf8')
    .replaceAll('\r\n', '\n');
  const fn = /export async function replaceInWorkspace[\s\S]*?\n}\n/.exec(source)?.[0] ?? '';
  assert.ok(fn, 'could not locate replaceInWorkspace in fsops.ts');
  assert.match(fn, /REPLACE_MATCH_LIMIT/, 'replace must scan with the replace limit');
  assert.match(fn, /assertReplaceIsComplete/, 'replace must reject an incomplete match set');
  assert.match(fn, /replaceInText/, 'replace must use the shared per-line replacement');

  const guard = fn.indexOf('assertReplaceIsComplete');
  const write = fn.indexOf('writeFile');
  assert.ok(
    guard > -1 && write > guard,
    'truncation must be rejected before any file is written to disk',
  );
});
