import { app, ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CppRunResult, CppSyntaxCheckResult } from '../shared/types';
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
  const digest = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 12);
  const binDir = path.join(app.getPath('temp'), 'him-cpp-bin');
  fs.mkdirSync(binDir, { recursive: true });
  const output = path.join(binDir, `${path.basename(filePath, extension)}-${digest}.exe`);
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
  const scriptPath = path.join(app.getPath('temp'), `him-cpp-run-${digest}.cmd`);
  fs.writeFileSync(scriptPath, script, 'utf8');

  return { ok: true, command: cppRunCommand(scriptPath), label: TOOLCHAIN_LABELS[toolchain.kind] };
}

export function checkCppSyntax(
  filePath: string,
  content: string,
  language: string,
): Promise<CppSyntaxCheckResult> {
  if (typeof filePath !== 'string' || typeof content !== 'string') {
    return Promise.resolve({ output: '', source: 'compiler' });
  }
  const toolchain = detectCppToolchain();
  if (!toolchain || toolchain.kind === 'msvc') {
    return Promise.resolve({ output: '', source: 'compiler' });
  }
  const isC = language === 'c' || filePath.toLowerCase().endsWith('.c');
  const compiler =
    toolchain.kind === 'gnu'
      ? isC
        ? 'gcc'
        : 'g++'
      : isC
        ? 'clang'
        : 'clang++';
  const std = isC ? 'c17' : 'c++20';
  const dir = path.dirname(filePath);
  const gameCfg = readGameDevConfig(dir);
  const incFlags = (gameCfg?.includeDirs || []).flatMap((inc) => ['-I', inc]);
  const args = [
    '-fsyntax-only',
    `-std=${std}`,
    '-Wall',
    '-Wextra',
    '-I',
    dir,
    ...incFlags,
    '-x',
    isC ? 'c' : 'c++',
    '-',
  ];

  return new Promise((resolve) => {
    let stderr = '';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({ output: stderr, source: compiler });
    };
    let child;
    try {
      child = spawn(compiler, args, {
        cwd: dir,
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'pipe'],
      });
    } catch {
      finish();
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish();
    }, 4000);
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < 32_000) stderr += chunk;
    });
    child.on('error', () => {
      clearTimeout(timer);
      finish();
    });
    child.on('close', () => {
      clearTimeout(timer);
      finish();
    });
    try {
      child.stdin?.end(content, 'utf8');
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

export async function compileCppForDebug(
  filePath: string,
): Promise<{ ok: true; program: string } | { ok: false; error: string }> {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { ok: false, error: 'Open a C or C++ file first.' };
  }
  const toolchain = detectCppToolchain();
  if (!toolchain) {
    return {
      ok: false,
      error: 'No C/C++ compiler found on PATH. Install MinGW/MSYS2 g++ or LLVM clang++.',
    };
  }
  if (toolchain.kind === 'msvc') {
    return {
      ok: false,
      error: 'Debugging auto-compiled C/C++ requires g++ or clang++ with GDB/CodeLLDB on PATH.',
    };
  }
  const extension = path.extname(filePath);
  const isC = extension.toLowerCase() === '.c';
  const compiler =
    toolchain.kind === 'gnu'
      ? isC
        ? 'gcc'
        : 'g++'
      : isC
        ? 'clang'
        : 'clang++';
  const std = isC ? 'c17' : 'c++20';
  const digest = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 12);
  const binDir = path.join(app.getPath('temp'), 'him-cpp-bin');
  fs.mkdirSync(binDir, { recursive: true });
  const output = path.join(binDir, `${path.basename(filePath, extension)}-debug-${digest}.exe`);

  const dir = path.dirname(filePath);
  const sourceText = fs.readFileSync(filePath, 'utf8');
  const detectedLibs = detectGameLibsFromSource(sourceText);
  const gameCfg = readGameDevConfig(dir);
  const incFlags = (gameCfg?.includeDirs || []).flatMap((inc) => ['-I', inc]);
  const libDirFlags = (gameCfg?.libDirs || []).flatMap((libDir) => ['-L', libDir]);
  const linkerFlags = [
    ...linkerFlagsForGameLibs(detectedLibs, toolchain.kind),
    ...(gameCfg?.libs || []).map((lib) => (lib.startsWith('-l') ? lib : `-l${lib}`)),
  ];

  const args = [
    `-std=${std}`,
    '-g',
    '-O0',
    filePath,
    '-o',
    output,
    '-I',
    dir,
    ...incFlags,
    ...libDirFlags,
    ...linkerFlags,
  ];

  return new Promise((resolve) => {
    let stderr = '';
    let settled = false;
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (code === 0 && fs.existsSync(output)) {
        resolve({ ok: true, program: output });
      } else {
        resolve({
          ok: false,
          error: stderr.trim() || `Compilation failed for ${path.basename(filePath)}.`,
        });
      }
    };
    const child = spawn(compiler, args, {
      cwd: dir,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish(1);
    }, 30_000);
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < 32_000) stderr += chunk;
    });
    child.on('error', (error: Error) => {
      clearTimeout(timer);
      stderr = error.message;
      finish(1);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish(code);
    });
  });
}

export function registerCppIpc(): void {
  ipcMain.handle('cpp:prepareRun', (_event, filePath: string) => prepareCppRun(filePath));
  ipcMain.handle(
    'cpp:checkSyntax',
    (_event, filePath: string, content: string, language: string) =>
      checkCppSyntax(filePath, content, language),
  );
}
