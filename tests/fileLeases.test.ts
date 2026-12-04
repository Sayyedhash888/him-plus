import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFileLease } from '../src/lib/agent/fileLeases.ts';

/**
 * Concurrent Mission Control sessions can edit the same file. The lease has to
 * serialise read-modify-write on one path, leave unrelated paths alone, and
 * never deadlock or strand a lease when an operation fails or is aborted.
 */

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(promise: Promise<T>, ms = 2000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('timed out — the lease deadlocked')), ms),
    ),
  ]);
}

test('serialises operations on the same path', async () => {
  const order: string[] = [];
  const run = (name: string) =>
    withFileLease('shared.txt', undefined, async () => {
      order.push(`${name}:start`);
      await delay(10);
      order.push(`${name}:end`);
    });

  await withTimeout(Promise.all([run('one'), run('two')]));

  assert.deepEqual(order, ['one:start', 'one:end', 'two:start', 'two:end']);
});

test('treats path separators and case as the same file on Windows', async () => {
  const order: string[] = [];
  const run = (name: string, path: string) =>
    withFileLease(path, undefined, async () => {
      order.push(`${name}:start`);
      await delay(10);
      order.push(`${name}:end`);
    });

  await withTimeout(Promise.all([run('one', 'src\\Main.ts'), run('two', 'src/main.ts')]));

  assert.deepEqual(order, ['one:start', 'one:end', 'two:start', 'two:end']);
});

test('does not block unrelated paths', async () => {
  const events: string[] = [];
  const run = (name: string, path: string) =>
    withFileLease(path, undefined, async () => {
      events.push(`${name}:start`);
      await delay(20);
      events.push(`${name}:end`);
    });

  await withTimeout(Promise.all([run('a', 'a.txt'), run('b', 'b.txt')]));

  // Both must have started before either finished.
  assert.equal(events.indexOf('a:start') < events.indexOf('a:end'), true);
  assert.equal(events.indexOf('b:start') < events.indexOf('b:end'), true);
  assert.ok(events.indexOf('b:start') < events.indexOf('a:end'));
});

test('multi-path operations acquire in a stable order and cannot deadlock', async () => {
  const run = (label: string, paths: string[]) =>
    withFileLease(paths, undefined, async () => {
      await delay(5);
      return label;
    });

  const results = await withTimeout(
    Promise.all([run('first', ['x', 'y']), run('second', ['y', 'x'])]),
  );

  assert.deepEqual(results, ['first', 'second']);
});

test('releases the lease when the operation throws', async () => {
  await assert.rejects(
    withFileLease('boom.txt', undefined, async () => {
      throw new Error('operation failed');
    }),
    /operation failed/,
  );

  assert.equal(await withFileLease('boom.txt', undefined, async () => 'next'), 'next');
});

test('aborting while waiting rejects and leaves no stranded lease', async () => {
  const controller = new AbortController();
  const holder = withFileLease('held.txt', undefined, async () => {
    await delay(30);
    return 'held';
  });
  const waiter = withFileLease('held.txt', controller.signal, async () => 'waited');

  controller.abort();
  await assert.rejects(withTimeout(waiter), /aborted/i);
  assert.equal(await withTimeout(holder), 'held');

  assert.equal(await withFileLease('held.txt', undefined, async () => 'after'), 'after');
});

test('an already-aborted signal rejects before running the operation', async () => {
  const controller = new AbortController();
  controller.abort();
  let ran = false;

  await assert.rejects(
    withFileLease('never.txt', controller.signal, async () => {
      ran = true;
    }),
    /aborted/i,
  );
  assert.equal(ran, false);
});

test('an empty path list runs without taking a lease', async () => {
  assert.equal(await withFileLease([], undefined, async () => 'free'), 'free');
});

test('repeated operations on one path keep working', async () => {
  for (let i = 0; i < 25; i += 1) {
    assert.equal(await withFileLease('churn.txt', undefined, async () => i), i);
  }
});
