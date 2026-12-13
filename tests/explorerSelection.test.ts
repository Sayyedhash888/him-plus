import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canDropIntoDir,
  moveDestination,
  pruneNestedSelections,
  selectRange,
  toggleSelection,
} from '../src/lib/explorerSelection.ts';

test('toggleSelection adds and removes items case-insensitively', () => {
  const first = toggleSelection([], 'D:\\Work\\a.cpp');
  assert.deepEqual(first, ['D:/Work/a.cpp']);
  const second = toggleSelection(first, 'D:/Work/b.cpp');
  assert.deepEqual(second, ['D:/Work/a.cpp', 'D:/Work/b.cpp']);
  const third = toggleSelection(second, 'D:/work/A.cpp');
  assert.deepEqual(third, ['D:/Work/b.cpp']);
});

test('selectRange selects contiguous visible items in either direction', () => {
  const visible = [
    'D:/Work/Ch1',
    'D:/Work/Ch1/a.cpp',
    'D:/Work/Ch2',
    'D:/Work/Ch2/b.cpp',
    'D:/Work/Ch3',
  ];
  assert.deepEqual(selectRange(visible, 'D:/Work/Ch1/a.cpp', 'D:/Work/Ch2/b.cpp'), [
    'D:/Work/Ch1/a.cpp',
    'D:/Work/Ch2',
    'D:/Work/Ch2/b.cpp',
  ]);
  assert.deepEqual(selectRange(visible, 'D:/Work/Ch2/b.cpp', 'D:/Work/Ch1'), [
    'D:/Work/Ch1',
    'D:/Work/Ch1/a.cpp',
    'D:/Work/Ch2',
    'D:/Work/Ch2/b.cpp',
  ]);
});

test('pruneNestedSelections drops children inside selected parent folders', () => {
  assert.deepEqual(
    pruneNestedSelections([
      'D:/Work/Ch2/a.cpp',
      'D:/Work/Ch2',
      'D:/Work/Ch2/sub/b.cpp',
      'D:/Work/Ch3/c.cpp',
    ]),
    ['D:/Work/Ch2', 'D:/Work/Ch3/c.cpp'],
  );
});

test('canDropIntoDir blocks self-drop, descendant drop, and same-parent drop', () => {
  assert.equal(canDropIntoDir(['D:/Work/a.cpp'], 'D:/Work/Ch3'), true);
  assert.equal(canDropIntoDir(['D:/Work/a.cpp'], 'D:/Work'), false);
  assert.equal(canDropIntoDir(['D:/Work/Ch2'], 'D:/Work/Ch2'), false);
  assert.equal(canDropIntoDir(['D:/Work/Ch2'], 'D:/Work/Ch2/sub'), false);
  assert.equal(canDropIntoDir(['D:/Work/Ch2', 'D:/Work/a.cpp'], 'D:/Work/Ch3'), true);
});

test('moveDestination builds normalized target path', () => {
  assert.equal(moveDestination('D:\\Work\\a.cpp', 'D:\\Work\\Chapter 3'), 'D:/Work/Chapter 3/a.cpp');
});
