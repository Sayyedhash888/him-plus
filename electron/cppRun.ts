import { app, ipcMain } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CppRunResult } from '../shared/types';
import { cppBuildScript, cppRunCommand, detectCppToolchain } from './cppToolchain';
import { detectGameLibsFromSource, linkerFlagsForGameLibs, readGameDevConfig } from './gameDev';

// cmd expands these even inside quotes, so a path containing them must never
// reach the generated batch file.
const UNSAFE_PATH = /[%"\r\n]/;

const TOOLCHAIN_LABELS: Record<string, string> = {
  msvc: 'MSVC',
  gnu: 'g++',
  clang: 'clang++',
};

export function prepareCppRun(filePath: string): CppRunResult {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Running C/C++ files is only wired up on Windows.' };
  }
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { ok: false, error: 'Open a C or C++ file first.' };
  }
  if (UNSAFE_PATH.test(filePath)) {
    return { ok: false, error: 'This file path cannot be used in a build script.' };
  }
  try {
    if (!fs.statSync(filePath).isFile()) return { ok: false, error: 'That path is not a file.' };
  } catch {
    return { ok: false, error: 'That file no longer exists.' };
  }

  const toolchain = detectCppToolchain();
  if (!toolchain) {
    return {
      ok: false,
      error: 'No C/C++ compiler found. Install LLVM (winget install LLVM.LLVM) or Visual Studio Build Tools.',
    };
  }

  const extension = path.extname(filePath);
  const output = path.join(path.dirname(filePath), `${path.basename(filePath, extension)}.exe`);
  const sourceText = fs.readFileSync(filePath, 'utf8');
  const detectedLibs = detectGameLibsFromSource(sourceText);
  const gameCfg = readGameDevConfig(path.dirname(filePath));
  const linkerArgs = [
    ...linkerFlagsForGameLibs(detectedLibs, toolchain.kind),
    ...(gameCfg?.libs || []).map((lib) =>
      toolchain.kind === 'msvc' ? (lib.endsWith('.lib') ? lib : `${lib}.lib`) : lib.startsWith('-l') ? lib : `-l${lib}`,
    ),
  ];
  const script = cppBuildScript(toolchain, {
    source: filePath,
    output,
    language: extension.toLowerCase() === '.c' ? 'c' : 'cpp',
    includeDirs: gameCfg?.includeDirs,
    libDirs: gameCfg?.libDirs,
    linkerArgs,
  });
  const digest = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 12);
  const scriptPath = path.join(app.getPath('temp'), `him-cpp-run-${digest}.cmd`);
  fs.writeFileSync(scriptPath, script, 'utf8');

  return { ok: true, command: cppRunCommand(scriptPath), label: TOOLCHAIN_LABELS[toolchain.kind] };
}

export function registerCppIpc(): void {
  ipcMain.handle('cpp:prepareRun', (_event, filePath: string) => prepareCppRun(filePath));
}
