import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFileSync } from 'node:fs';

test('config.ts normalizes disableAgentMode and forces ide mode when enabled', () => {
  const src = readFileSync(new URL('../electron/config.ts', import.meta.url), 'utf8');
  assert.match(src, /disableAgentMode:\s*false/);
  assert.match(src, /prefsRaw\.disableAgentMode\s*===\s*true\s*\|\|\s*prefsRaw\.mode\s*===\s*'ide'\s*\?\s*'ide'\s*:\s*'agent'/);
  assert.match(src, /disableAgentMode:\s*prefsRaw\.disableAgentMode\s*===\s*true/);
  assert.ok(fs.existsSync(new URL('../src/components/SettingsModal.tsx', import.meta.url)));
});
