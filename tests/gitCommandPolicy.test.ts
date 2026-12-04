import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GIT_LOCAL_TIMEOUT_MS,
  GIT_NETWORK_TIMEOUT_MS,
  buildStashArgs,
  gitFailureHint,
  gitTimeoutFor,
} from '../electron/gitCommandPolicy.ts';

test('local commands keep the short timeout', () => {
  assert.equal(gitTimeoutFor(['status']), GIT_LOCAL_TIMEOUT_MS);
  assert.equal(gitTimeoutFor(['log', '--oneline']), GIT_LOCAL_TIMEOUT_MS);
  assert.equal(gitTimeoutFor(['diff', '--', 'src/app.ts']), GIT_LOCAL_TIMEOUT_MS);
});

test('network commands get a longer timeout than local ones', () => {
  assert.ok(GIT_NETWORK_TIMEOUT_MS > GIT_LOCAL_TIMEOUT_MS);
  for (const sub of ['pull', 'push', 'fetch', 'clone']) {
    assert.equal(gitTimeoutFor([sub]), GIT_NETWORK_TIMEOUT_MS, sub);
  }
});

test('a leading -C <dir> does not hide the subcommand', () => {
  assert.equal(gitTimeoutFor(['-C', 'D:/repo', 'push']), GIT_NETWORK_TIMEOUT_MS);
  assert.equal(gitTimeoutFor(['-C', 'D:/repo', 'status']), GIT_LOCAL_TIMEOUT_MS);
});

test('a network subcommand after other arguments is still recognised', () => {
  assert.equal(gitTimeoutFor(['--no-pager', 'push', 'origin', 'main']), GIT_NETWORK_TIMEOUT_MS);
});

test('no arguments falls back to the local timeout', () => {
  assert.equal(gitTimeoutFor([]), GIT_LOCAL_TIMEOUT_MS);
});

test('a stash message is passed as a single --message argument', () => {
  assert.deepEqual(buildStashArgs('wip'), ['stash', 'push', '--message=wip']);
  assert.deepEqual(buildStashArgs('  spaced out  '), ['stash', 'push', '--message=spaced out']);
});

test('a message that git could read as an option cannot become one', () => {
  assert.deepEqual(buildStashArgs('--include-untracked'), [
    'stash',
    'push',
    '--message=--include-untracked',
  ]);
});

test('a missing or blank message stashes without one', () => {
  assert.deepEqual(buildStashArgs(undefined), ['stash', 'push']);
  assert.deepEqual(buildStashArgs(''), ['stash', 'push']);
  assert.deepEqual(buildStashArgs('   '), ['stash', 'push']);
});

test('a non-string message from the renderer is ignored instead of throwing', () => {
  assert.deepEqual(buildStashArgs(42), ['stash', 'push']);
  assert.deepEqual(buildStashArgs({ message: 'wip' }), ['stash', 'push']);
  assert.deepEqual(buildStashArgs(null), ['stash', 'push']);
});

test('a credential failure explains that HIM+ cannot prompt', () => {
  const hint = gitFailureHint({
    stderr: "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
  });
  assert.match(hint, /credential/i);
  assert.match(hint, /prompt/i);
});

test('an authentication failure and a rejected SSH key are both explained', () => {
  assert.match(gitFailureHint({ stderr: 'fatal: Authentication failed for ...' }), /credential/i);
  assert.match(gitFailureHint({ stderr: 'Permission denied (publickey).' }), /ssh/i);
});

test('a killed transfer says it was stopped by the time limit', () => {
  assert.match(gitFailureHint({ stderr: '', killed: true }), /time limit/i);
});

test('an unrelated failure gets no hint', () => {
  assert.equal(gitFailureHint({ stderr: 'fatal: not a git repository' }), '');
  assert.equal(gitFailureHint({}), '');
});

test('git.ts actually applies the policy', () => {
  const source = readFileSync(new URL('../electron/git.ts', import.meta.url), 'utf8');
  assert.match(source, /timeout:\s*gitTimeoutFor\(args\)/);
  assert.doesNotMatch(source, /timeout:\s*20_000/);
  assert.match(source, /buildStashArgs\(message\)/);
  assert.match(source, /gitFailureHint\(/);
});
