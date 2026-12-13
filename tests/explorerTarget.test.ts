import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveExplorerCreateDir } from '../src/lib/explorerTarget.ts';

test('returns workspace root when nothing is selected in explorer', () => {
  assert.equal(resolveExplorerCreateDir('D:\\C++ Programming', null), 'D:/C++ Programming');
});

test('creates inside selected subfolder such as Chapter 3', () => {
  assert.equal(
    resolveExplorerCreateDir('D:\\C++ Programming', {
      path: 'D:\\C++ Programming\\Chapter 3',
      isDirectory: true,
    }),
    'D:/C++ Programming/Chapter 3',
  );
});

test('creates inside parent folder when a file inside a subfolder is selected', () => {
  assert.equal(
    resolveExplorerCreateDir('D:\\C++ Programming', {
      path: 'D:/C++ Programming/Chapter 2/01_if_else_statements.cpp',
      isDirectory: false,
    }),
    'D:/C++ Programming/Chapter 2',
  );
});

test('creates inside workspace root when a top-level file is selected', () => {
  assert.equal(
    resolveExplorerCreateDir('D:\\C++ Programming', {
      path: 'D:/C++ Programming/05_string_methods.cpp',
      isDirectory: false,
    }),
    'D:/C++ Programming',
  );
});

test('falls back to workspace root if selected path is outside workspace', () => {
  assert.equal(
    resolveExplorerCreateDir('D:\\C++ Programming', {
      path: 'D:/OtherProject/Chapter 3',
      isDirectory: true,
    }),
    'D:/C++ Programming',
  );
});
