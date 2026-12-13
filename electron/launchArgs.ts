import fs from 'node:fs';
import path from 'node:path';
import type { LaunchTarget } from '../shared/types.ts';

/**
 * Extracts a folder or file launch target from Electron's argv.
 * Supports `--workspace <path>`, `-w <path>`, and positional paths passed by
 * Windows Explorer ("Open with HIM+").
 */
export function parseLaunchTarget(
  argv: string[],
  options: { isPackaged?: boolean; stat?: (p: string) => { isDirectory(): boolean; isFile(): boolean } } = {},
): LaunchTarget | null {
  const args = argv.slice(1);
  let rawTarget = '';

  const flagIndex = args.findIndex((arg) => arg === '--workspace' || arg === '-w');
  if (flagIndex >= 0 && args[flagIndex + 1] && !args[flagIndex + 1].startsWith('-')) {
    rawTarget = args[flagIndex + 1];
  } else {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (!arg || arg.startsWith('-')) continue;
      // In unpackaged `electron .` dev runs, argv[1] is "." or the main script.
      if (!options.isPackaged && i === 0 && (arg === '.' || arg.endsWith('main.cjs') || arg.endsWith('main.ts'))) {
        continue;
      }
      rawTarget = arg;
      break;
    }
  }

  const trimmed = rawTarget.trim().replace(/^"+|"+$/g, '');
  if (!trimmed) return null;
  // Windows Explorer "%V" on drive roots can produce `"D:\"` -> handle cleanly.
  const resolved = path.resolve(trimmed);
  const statFn = options.stat ?? ((p: string) => fs.statSync(p));
  try {
    const st = statFn(resolved);
    if (st.isDirectory()) return { workspace: resolved, file: null };
    if (st.isFile()) return { workspace: path.dirname(resolved), file: resolved };
  } catch {
    if (flagIndex >= 0) return { workspace: resolved, file: null };
  }
  return null;
}
