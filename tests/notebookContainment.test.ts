import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;
const notebook = fs.readFileSync(path.join(root, '../electron/nb.ts'), 'utf8');
const fsops = fs.readFileSync(path.join(root, '../electron/fsops.ts'), 'utf8');
const main = fs.readFileSync(path.join(root, '../electron/main.ts'), 'utf8');
const preload = fs.readFileSync(path.join(root, '../electron/preload.ts'), 'utf8');

test('notebook IPC shares the realpath file guard instead of raw path.resolve', () => {
  assert.match(notebook, /import \{ guardWorkspacePath \} from '\.\/fsops'/);
  assert.match(notebook, /function resolveNotebookPath[\s\S]*?return guardWorkspacePath\(notebookPath\)/);
  assert.doesNotMatch(notebook, /path\.resolve\(notebookPath\)/);
  assert.match(fsops, /export function guardWorkspacePath/);
  assert.match(fsops, /return resolveContainedReal\(/);
});

test('every notebook operation that performs I/O or starts a kernel resolves a guarded path', () => {
  for (const fn of ['openNotebook', 'saveNotebook', 'executeNotebook', 'restartNotebookKernel', 'selectNotebookKernel']) {
    const start = notebook.indexOf(`export async function ${fn}`);
    assert.ok(start >= 0, `${fn} exists`);
    const body = notebook.slice(start, start + 900);
    assert.match(body, /resolveNotebookPath\(/, `${fn} uses the workspace guard`);
  }
  assert.match(notebook, /interruptNotebookKernel[\s\S]*?bridges\.get\(resolveNotebookPath\(notebookPath\)\)/);
  assert.match(notebook, /nb:dispose[\s\S]*?disposeNotebook\(resolveNotebookPath\(notebookPath\)\)/);
});

test('renderer sandbox, isolation, and minimal preload stay enabled together', () => {
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(preload, /import \{ contextBridge, ipcRenderer \} from 'electron'/);
  assert.doesNotMatch(preload, /from ['"]node:/);
  assert.doesNotMatch(preload, /require\(['"]node:/);
});
