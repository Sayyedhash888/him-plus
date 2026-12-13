import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Source files are UTF-8. A mojibake run is the signature of text that was
 * decoded as latin-1 and re-saved, which shows up in the UI as "â€”" instead
 * of an em dash.
 */
const MOJIBAKE_MARKERS = ['â€', 'â†', 'â€œ', 'Ã', 'Â', 'âˆ'];

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry.startsWith('.')) continue;
      found.push(...sourceFiles(full));
      continue;
    }
    if (/\.(ts|tsx|css|json|md)$/.test(entry)) found.push(full);
  }
  return found;
}

test('no source file contains mojibake text', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const offenders: string[] = [];
  for (const file of [...sourceFiles(join(root, 'src')), ...sourceFiles(join(root, 'electron'))]) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (MOJIBAKE_MARKERS.some((marker) => line.includes(marker))) {
        offenders.push(`${file.replace(root, '')}:${index + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
});
