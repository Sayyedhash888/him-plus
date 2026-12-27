import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { parseSnippets, starterPack } from '../src/lib/snippetPacks.ts';
import { relatedPaths } from '../src/lib/agent/relatedPaths.ts';
import { createFileSearch, rankFiles } from '../src/lib/quickOpen.ts';

test('related paths rank file names over directory hints and exclude active files', () => {
  const files = ['src/debug/store.ts', 'src/DebugPane.tsx', 'src/debug.ts', 'src/config.ts'];
  assert.deepEqual(relatedPaths(files, 'fix debug pane', 'src/debug.ts'), ['src/DebugPane.tsx', 'src/debug/store.ts']);
  assert.deepEqual(relatedPaths(files, 'please fix this'), []);
  assert.equal(relatedPaths(Array.from({ length: 99 }, (_, i) => 'debug/file' + i), 'debug').length, 8);
});

test('cached file search handles backspace, casing and unrelated queries', () => {
  const files = ['src\\main.ts', 'a/main.ts', 'test/Man.ts', 'manual.md', 'README'];
  const search = createFileSearch(files);
  for (const query of ['m', 'ma', 'mat', 'MA', 'main', '', 'README', 'none', 'a', 'a/m']) {
    assert.deepEqual(search(query), rankFiles(files, query));
  }
});

test('snippet packs support scopes, aliases, multiline templates and placeholders', () => {
  const entries = parseSnippets('{"Example":{"prefix":["one","two"],"scope":"python, ruby","body":["line","$0"]}}');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[1].languages, ['python', 'ruby']);
  assert.equal(entries[1].body, 'line\n$0');
  assert.equal(parseSnippets(starterPack.source).length, 4);
});

test('invalid or oversized snippet packs fail before registration', () => {
  for (const source of ['null', '[]', '{}', '{"x":{"prefix":"z","body":[1]}}', 'x'.repeat(131073)]) {
    assert.throws(() => parseSnippets(source));
  }
});

function debuggerStore(request: (input: any) => Promise<unknown>) {
  const { outputFiles } = buildSync({
    entryPoints: ['src/store/debug.ts'], bundle: true, write: false, platform: 'node', format: 'cjs',
  });
  const module = { exports: {} as any };
  new Function('module', 'window', 'localStorage', outputFiles[0].text)(
    module, { him: { debug: { request } } }, { getItem: () => null },
  );
  return module.exports.useDebugStore;
}

test('debugger expands nested variables by identity across duplicate names', async () => {
  const store = debuggerStore(async () => ({ variables: [{ name: 'answer', value: '42' }] }));
  const nested = { name: 'x', variablesReference: 4 };
  const other = { name: 'x', variablesReference: 7 };
  store.setState({ scopes: [{ variables: [{ children: [nested] }] }, { variables: [other] }] });
  await store.getState().loadVariable(nested);
  const scopes = store.getState().scopes;
  assert.equal(scopes[0].variables[0].children[0].children[0].value, '42');
  assert.equal(scopes[1].variables[0], other);
});

test('debugger loads Locals automatically and clears breakpoints in the adapter', async () => {
  const calls: any[] = [];
  const store = debuggerStore(async input => {
    calls.push(input);
    return { scopes: [{ name: 'Locals', variablesReference: 4 }], variables: [{ name: 'foo', value: '1' }] };
  });
  const get = store.getState;
  store.setState({ status: 'stopped', frames: [{ id: 1 }], breakpoints: { 'main.py': [1, 2] } });
  await get().selectFrame(1);
  assert.equal(get().scopes[0].variables[0].name, 'foo');
  get().clearBreakpoints();
  assert.deepEqual(calls.at(-1).args.breakpoints, []);
  assert.equal(calls.at(-1).args.source.path, 'main.py');
  get().handleEvent('terminated', {});
  assert.equal(get().status, 'idle');
  assert.equal(get().frames.length, 0);
});

test('late stack traces cannot replace state after continue', async () => {
  const pending = Promise.withResolvers<unknown>();
  const get = debuggerStore(() => pending.promise).getState;
  get().handleEvent('stopped', { threadId: 2 });
  get().handleEvent('continued', {});
  pending.resolve({ stackFrames: [{ id: 10 }] });
  await pending.promise;
  assert.equal(get().selectedFrameId, null);
  assert.deepEqual(get().frames, []);
});
