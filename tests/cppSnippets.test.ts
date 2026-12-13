import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CPP_ADVANCED_SNIPPET,
  CPP_MINIMAL_SNIPPET,
  cppCompletionSpecs,
  matchCppAbbrev,
} from '../src/lib/cppSnippets.ts';

test('matchCppAbbrev matches standalone ! and !!! at start of line or whitespace', () => {
  const one = matchCppAbbrev('!');
  assert.ok(one);
  assert.equal(one.trigger, '!');
  assert.equal(one.exact, true);
  assert.equal(one.startColumn, 1);
  assert.equal(one.snippet, CPP_MINIMAL_SNIPPET);

  const indented = matchCppAbbrev('  !!!');
  assert.ok(indented);
  assert.equal(indented.trigger, '!!!');
  assert.equal(indented.exact, true);
  assert.equal(indented.startColumn, 3);
  assert.equal(indented.snippet, CPP_ADVANCED_SNIPPET);
});

test('matchCppAbbrev keeps !! open for completion without direct exact expansion', () => {
  const two = matchCppAbbrev('!!');
  assert.ok(two);
  assert.equal(two.trigger, '!!');
  assert.equal(two.exact, false);
  assert.equal(two.snippet, null);
});

test('matchCppAbbrev ignores C++ expressions, operators, and trailing text', () => {
  assert.equal(matchCppAbbrev('if (!'), null);
  assert.equal(matchCppAbbrev('x != '), null);
  assert.equal(matchCppAbbrev('!!!!'), null);
  assert.equal(matchCppAbbrev('!', 'foo'), null);
});

test('cppCompletionSpecs returns expected range and snippets for ! and !!!', () => {
  const oneSpecs = cppCompletionSpecs('!', 1, 2);
  assert.equal(oneSpecs.length, 2);
  assert.equal(oneSpecs[0].label, '!');
  assert.equal(oneSpecs[0].preselect, true);
  assert.equal(oneSpecs[0].startColumn, 1);
  assert.equal(oneSpecs[0].endColumn, 2);
  assert.match(oneSpecs[0].insertText, /#include <iostream>[\s\S]*int main\(\)\{/);

  const threeSpecs = cppCompletionSpecs('!!!', 1, 4);
  assert.equal(threeSpecs.length, 1);
  assert.equal(threeSpecs[0].label, '!!!');
  assert.equal(threeSpecs[0].preselect, true);
  assert.equal(threeSpecs[0].startColumn, 1);
  assert.equal(threeSpecs[0].endColumn, 4);
  assert.match(threeSpecs[0].insertText, /namespace app/);
  assert.match(threeSpecs[0].insertText, /std::span<const std::string_view> args/);
  assert.match(threeSpecs[0].insertText, /<< '\\n';/);
});
