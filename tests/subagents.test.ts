import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SubagentRegistry,
  resolveSubagentPermission,
  subagentRunFailed,
} from '../src/lib/agent/subagents.ts';

/**
 * Approval cards are rendered for the active session only, and spawning a
 * subagent deliberately leaves the parent session active. A child that needs an
 * approval therefore waits for a card nobody can reach, and the parent blocks
 * on the child forever. The permission rule below exists to make that
 * impossible.
 */

test('a subagent never inherits a mode that would need an approval card', () => {
  assert.equal(resolveSubagentPermission('review', 'review'), 'plan');
  assert.equal(resolveSubagentPermission('review', 'auto'), 'plan');
  assert.equal(resolveSubagentPermission('plan', 'review'), 'plan');
  assert.equal(resolveSubagentPermission('plan', 'auto'), 'plan');
  assert.equal(resolveSubagentPermission('auto', 'review'), 'plan');
});

test('an auto parent may run an auto child, which needs no approval', () => {
  assert.equal(resolveSubagentPermission('auto', 'auto'), 'auto');
});

test('the default and any unknown request resolve to plan', () => {
  assert.equal(resolveSubagentPermission('auto', undefined), 'plan');
  assert.equal(resolveSubagentPermission('review', undefined), 'plan');
  assert.equal(resolveSubagentPermission('auto', 'nonsense'), 'plan');
});

test('a subagent run that never completed counts as a failure', () => {
  // sendPrompt resolves without running when there is no model, no workspace,
  // or the session is busy; reporting that as a successful delegation hides it.
  assert.equal(subagentRunFailed('completed'), false);
  assert.equal(subagentRunFailed('queued'), true);
  assert.equal(subagentRunFailed('running'), true);
  assert.equal(subagentRunFailed('waiting'), true);
  assert.equal(subagentRunFailed('stopped'), true);
  assert.equal(subagentRunFailed('error'), true);
});

test('the registry records children per parent session', () => {
  const registry = new SubagentRegistry();
  registry.register('parent', 'child-1');
  registry.register('parent', 'child-2');
  registry.register('other', 'child-3');

  assert.deepEqual(registry.childrenOf('parent'), ['child-1', 'child-2']);
  assert.deepEqual(registry.childrenOf('other'), ['child-3']);
  assert.deepEqual(registry.childrenOf('unknown'), []);
});

test('the registry knows which sessions are themselves subagents', () => {
  const registry = new SubagentRegistry();
  registry.register('parent', 'child-1');

  assert.equal(registry.isSubagent('child-1'), true);
  assert.equal(registry.isSubagent('parent'), false);
  assert.equal(registry.isSubagent('stranger'), false);
});

test('a subagent cannot spawn further subagents', () => {
  const registry = new SubagentRegistry();
  registry.register('parent', 'child-1');

  assert.equal(registry.canSpawn('parent'), true);
  assert.equal(registry.canSpawn('child-1'), false);
});

test('forgetting a session drops it as a child and as a parent', () => {
  const registry = new SubagentRegistry();
  registry.register('parent', 'child-1');
  registry.register('child-1', 'grandchild');

  registry.forget('child-1');

  assert.deepEqual(registry.childrenOf('parent'), []);
  assert.equal(registry.isSubagent('child-1'), false);
  assert.deepEqual(registry.childrenOf('child-1'), []);
  assert.equal(registry.canSpawn('child-1'), true);
});

test('pruning drops children whose sessions no longer exist', () => {
  const registry = new SubagentRegistry();
  registry.register('parent', 'child-1');
  registry.register('parent', 'child-2');

  registry.prune((id) => id === 'child-2');

  assert.deepEqual(registry.childrenOf('parent'), ['child-2']);
  assert.equal(registry.isSubagent('child-1'), false);
  assert.equal(registry.isSubagent('child-2'), true);
});
