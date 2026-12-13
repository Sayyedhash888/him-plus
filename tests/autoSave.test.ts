import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_AUTO_SAVE_MS,
  MAX_AUTO_SAVE_MS,
  MIN_AUTO_SAVE_MS,
  normalizeAutoSaveDelayMs,
} from '../shared/autoSave.ts';

test('normalizeAutoSaveDelayMs disables auto save for non-positive or invalid values', () => {
  assert.equal(normalizeAutoSaveDelayMs(undefined), 0);
  assert.equal(normalizeAutoSaveDelayMs(null), 0);
  assert.equal(normalizeAutoSaveDelayMs(0), 0);
  assert.equal(normalizeAutoSaveDelayMs(-500), 0);
  assert.equal(normalizeAutoSaveDelayMs(Number.NaN), 0);
  assert.equal(normalizeAutoSaveDelayMs(Number.POSITIVE_INFINITY), 0);
});

test('normalizeAutoSaveDelayMs clamps positive values into valid millisecond bounds', () => {
  assert.equal(normalizeAutoSaveDelayMs(10), MIN_AUTO_SAVE_MS);
  assert.equal(normalizeAutoSaveDelayMs(999_999), MAX_AUTO_SAVE_MS);
  assert.equal(normalizeAutoSaveDelayMs(1234.6), 1235);
  assert.equal(normalizeAutoSaveDelayMs(DEFAULT_AUTO_SAVE_MS), 1000);
});

test('config normalization and editor store wire autoSaveDelayMs', () => {
  const configSrc = readFileSync(new URL('../electron/config.ts', import.meta.url), 'utf8');
  const editorSrc = readFileSync(new URL('../src/store/editor.ts', import.meta.url), 'utf8');
  assert.match(configSrc, /autoSaveDelayMs:\s*0/);
  assert.match(configSrc, /normalizeAutoSaveDelayMs\(prefsRaw\.autoSaveDelayMs\)/);
  assert.match(editorSrc, /scheduleAutoSave\(/);
  assert.match(editorSrc, /dirty:\s*item\.content\s*!==\s*contentSnapshot/);
});
