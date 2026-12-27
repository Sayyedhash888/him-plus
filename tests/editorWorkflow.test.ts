import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

// Load the renderer store with a private bridge. No user files are touched.
function editor() {
  const { outputFiles } = buildSync({
    entryPoints: ['src/store/editor.ts'], bundle: true, write: false,
    platform: 'node', format: 'cjs',
  });
  const bridge = {
    fs: {
      readFile: async (path: string) => ({ path, content: 'disk' }),
      writeFile: async () => {},
    },
    nb: { save: async () => {} },
  };
  const module = { exports: {} as any };
  new Function('module', 'window', 'localStorage', outputFiles[0].text)(module, { him: bridge }, { getItem: () => null });
  return { store: module.exports.useEditorStore, bridge };
}

test('tab navigation wraps in either pane and reopen history is workspace-local', async () => {
  const { store } = editor();
  const get = store.getState;
  for (const path of ['a.ts', 'b.ts', 'c.ts']) await get().openFile(path);
  get().cycleTab(1);
  assert.equal(get().activePath, 'a.ts');
  await get().openFile('a.ts', { side: true });
  get().cycleTab(-1);
  assert.equal(get().splitPath, 'c.ts');
  assert.equal(get().activePath, 'a.ts');
  get().closeTab('c.ts', true);
  get().closeTab('b.ts', true);
  await get().reopenClosed();
  assert.equal(get().activePath, 'b.ts');
  get().closeTab('b.ts');
  assert.deepEqual(get().recentlyClosed, ['c.ts']);
  get().closeAll();
  assert.deepEqual(get().recentlyClosed, []);
});

test('save all keeps a newer text edit dirty until the next save', async () => {
  const { store } = editor();
  const get = store.getState;
  await get().openFile('a.ts');
  get().updateContent('a.ts', 'first');
  const saving = get().saveAll();
  get().updateContent('a.ts', 'second');
  assert.equal(await saving, false);
  assert.equal(get().tabs[0].savedContent, 'first');
  assert.equal(get().tabs[0].content, 'second');
  assert.equal(await get().saveAll(), true);
});

test('a notebook edit during save must survive save-and-close', async () => {
  const { store } = editor();
  store.setState({ tabs: [{ path: 'a.ipynb', kind: 'notebook', notebook: {}, dirty: true }] });
  const saving = store.getState().save('a.ipynb');
  store.getState().updateNotebook('a.ipynb', { cells: [] });
  assert.equal(await saving, false);
  assert.equal(store.getState().tabs[0].dirty, true);
  assert.equal(await store.getState().saveAll(), true);
});
