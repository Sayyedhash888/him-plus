import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseLaunchTarget } from '../electron/launchArgs.ts';

test('parses --workspace flag', () => {
  const target = parseLaunchTarget(['HIM+.exe', '--workspace', 'D:\\C++ Programming'], {
    isPackaged: true,
    stat: () => ({ isDirectory: () => true, isFile: () => false }),
  });
  assert.deepEqual(target, { workspace: path.resolve('D:\\C++ Programming'), file: null });
});

test('parses positional directory from Windows Explorer context menu', () => {
  const target = parseLaunchTarget(['HIM+.exe', 'D:\\C++ Programming'], {
    isPackaged: true,
    stat: () => ({ isDirectory: () => true, isFile: () => false }),
  });
  assert.deepEqual(target, { workspace: path.resolve('D:\\C++ Programming'), file: null });
});

test('parses positional file and resolves parent workspace', () => {
  const file = path.resolve('D:\\C++ Programming\\main.cpp');
  const target = parseLaunchTarget(['HIM+.exe', file], {
    isPackaged: true,
    stat: () => ({ isDirectory: () => false, isFile: () => true }),
  });
  assert.deepEqual(target, { workspace: path.dirname(file), file });
});

test('ignores "." entrypoint in unpackaged electron dev runs', () => {
  const target = parseLaunchTarget(['electron.exe', '.'], {
    isPackaged: false,
    stat: () => ({ isDirectory: () => true, isFile: () => false }),
  });
  assert.equal(target, null);
});
