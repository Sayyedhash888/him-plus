import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReplaceConfirmation } from '../src/lib/searchReplaceGuard.ts';

/**
 * Replace-all rewrites files on disk with no per-file review step, so the user
 * has to see the scale of what they are about to do before it happens.
 */

test('always asks before replacing, and names the scale', () => {
  const options = buildReplaceConfirmation({ matches: 42, files: 7, truncated: false });

  assert.equal(options.title, 'Replace all matches?');
  assert.match(options.message, /42/);
  assert.match(options.message, /7/);
  assert.equal(options.danger, true);
  assert.equal(options.confirmLabel, 'Replace all');
});

test('uses singular wording for one match in one file', () => {
  const options = buildReplaceConfirmation({ matches: 1, files: 1, truncated: false });

  assert.match(options.message, /1 line in 1 file\./);
  assert.doesNotMatch(options.message, /lines/);
});

test('warns when the visible match list was truncated', () => {
  const options = buildReplaceConfirmation({ matches: 150, files: 20, truncated: true });

  assert.match(options.detail ?? '', /more matches than shown|incomplete/i);
});

test('does not claim a truncated search is complete', () => {
  const options = buildReplaceConfirmation({ matches: 150, files: 20, truncated: true });

  assert.doesNotMatch(options.message, /all 150/);
});

test('still asks when no search result is available yet', () => {
  const options = buildReplaceConfirmation({ matches: 0, files: 0, truncated: false });

  assert.equal(options.title, 'Replace all matches?');
  assert.match(options.message, /every match/i);
  assert.equal(options.danger, true);
});

test('counts matching lines, not occurrences, because search lists one match per line', () => {
  const options = buildReplaceConfirmation({ matches: 42, files: 7, truncated: false });

  assert.match(options.message, /42 lines? in 7 files/);
  assert.doesNotMatch(options.message, /occurrence/i);
});

test('says that every occurrence on those lines is replaced', () => {
  const options = buildReplaceConfirmation({ matches: 42, files: 7, truncated: false });

  assert.match(options.detail ?? '', /every occurrence on those lines/i);
});
