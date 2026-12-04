import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BackgroundRegistry } from '../electron/backgroundProcesses.ts';

/**
 * Background processes outlive a single tool call, so the registry has to bound
 * how much it keeps and be able to terminate everything it started. Without a
 * cap the map grows for the lifetime of the app; without a kill-all the shells
 * it spawned survive the app quitting.
 */

function entry(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    command: `cmd ${id}`,
    cwd: 'D:/repo',
    handle: { pid: id },
    running: true,
    code: null,
    startedAt: 1,
    output: '',
    truncated: false,
    ...overrides,
  };
}

test('stores and retrieves entries', () => {
  const registry = new BackgroundRegistry({ maxEntries: 5 });
  registry.add(entry('a') as never);
  registry.add(entry('b') as never);

  assert.equal(registry.get('a')?.id, 'a');
  assert.equal(registry.get('missing'), undefined);
  assert.deepEqual(
    registry.list().map((item) => item.id),
    ['a', 'b'],
  );
});

test('appending output is capped and flagged as truncated', () => {
  const registry = new BackgroundRegistry({ maxEntries: 5, maxOutput: 10 });
  registry.add(entry('a') as never);

  registry.append('a', '0123456789');
  assert.equal(registry.get('a')?.output, '0123456789');
  assert.equal(registry.get('a')?.truncated, false);

  registry.append('a', 'ABC');
  assert.equal(registry.get('a')?.output.length, 10);
  assert.equal(registry.get('a')?.output.endsWith('ABC'), true);
  assert.equal(registry.get('a')?.truncated, true);
});

test('appending to an unknown process is ignored', () => {
  const registry = new BackgroundRegistry({ maxEntries: 5 });
  assert.doesNotThrow(() => registry.append('missing', 'data'));
});

test('exiting records the code and stops the entry', () => {
  const registry = new BackgroundRegistry({ maxEntries: 5 });
  registry.add(entry('a') as never);

  registry.markExited('a', 3);

  assert.equal(registry.get('a')?.running, false);
  assert.equal(registry.get('a')?.code, 3);
  assert.ok(typeof registry.get('a')?.endedAt === 'number');
});

test('adding past the cap evicts the oldest finished entry', () => {
  const registry = new BackgroundRegistry({ maxEntries: 2 });
  registry.add(entry('a') as never);
  registry.add(entry('b') as never);
  registry.markExited('a', 0);

  registry.add(entry('c') as never);

  assert.deepEqual(
    registry.list().map((item) => item.id),
    ['b', 'c'],
  );
});

test('adding past the cap refuses when everything is still running', () => {
  const registry = new BackgroundRegistry({ maxEntries: 2 });
  registry.add(entry('a') as never);
  registry.add(entry('b') as never);

  assert.throws(() => registry.add(entry('c') as never), /too many background processes/i);
  assert.deepEqual(
    registry.list().map((item) => item.id),
    ['a', 'b'],
  );
});

test('deleting an entry removes it', () => {
  const registry = new BackgroundRegistry({ maxEntries: 5 });
  registry.add(entry('a') as never);

  assert.equal(registry.delete('a'), true);
  assert.equal(registry.delete('a'), false);
  assert.equal(registry.get('a'), undefined);
});

test('killAll terminates only the running entries', () => {
  const registry = new BackgroundRegistry({ maxEntries: 5 });
  registry.add(entry('a') as never);
  registry.add(entry('b') as never);
  registry.markExited('b', 0);

  const killed: string[] = [];
  const count = registry.killAll((handle) => killed.push((handle as { pid: string }).pid));

  assert.deepEqual(killed, ['a']);
  assert.equal(count, 1);
  assert.equal(registry.get('a')?.running, false);
});
