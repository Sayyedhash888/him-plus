import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  clangdInstallCandidates,
  cppBuildScript,
  cppRunCommand,
  detectCppToolchain,
  msvcQueryDriverArgs,
} from '../electron/cppToolchain.ts';

const PROGRAM_FILES_X86 = 'C:\\Program Files (x86)';
const PROGRAM_FILES = 'C:\\Program Files';
const VS_ROOT = path.join(PROGRAM_FILES_X86, 'Microsoft Visual Studio');
const EDITION_ROOT = path.join(VS_ROOT, '2022', 'BuildTools');
const VCVARS = path.join(EDITION_ROOT, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
const VC_TOOLS = path.join(EDITION_ROOT, 'VC', 'Tools');

function msvcProbe() {
  return {
    platform: 'win32' as const,
    env: { 'ProgramFiles(x86)': PROGRAM_FILES_X86, ProgramFiles: PROGRAM_FILES },
    exists: (candidate: string) => candidate === VCVARS,
    onPath: () => false,
    readDir: (dir: string) => {
      if (dir === VS_ROOT) return ['2022'];
      if (dir === path.join(VS_ROOT, '2022')) return ['BuildTools'];
      return [];
    },
  };
}

test('detects MSVC Build Tools when no compiler is on PATH', () => {
  assert.deepEqual(detectCppToolchain(msvcProbe()), {
    kind: 'msvc',
    vcvars: VCVARS,
    toolsDir: VC_TOOLS,
  });
});

test('prefers a compiler that is already on PATH over MSVC', () => {
  const probe = { ...msvcProbe(), onPath: (command: string) => command === 'g++' };
  assert.deepEqual(detectCppToolchain(probe), { kind: 'gnu' });
});

test('returns no toolchain when nothing is installed', () => {
  assert.equal(
    detectCppToolchain({
      platform: 'win32',
      env: { ProgramFiles: PROGRAM_FILES },
      exists: () => false,
      onPath: () => false,
      readDir: () => [],
    }),
    null,
  );
});

test('does not look for MSVC off Windows', () => {
  assert.equal(detectCppToolchain({ ...msvcProbe(), platform: 'linux' }), null);
});

test('builds an MSVC script that loads vcvars, compiles and runs', () => {
  const script = cppBuildScript(
    { kind: 'msvc', vcvars: VCVARS, toolsDir: VC_TOOLS },
    {
      source: 'D:\\C++ Programming\\main.cpp',
      output: 'D:\\C++ Programming\\main.exe',
      language: 'cpp',
    },
  );
  const lines = script.split('\n').map((line) => line.trim());
  assert.equal(lines[0], '@echo off');
  assert.ok(lines.includes(`call "${VCVARS}" >nul`));
  assert.ok(
    lines.includes(
      'cl /nologo /EHsc /std:c++20 "D:\\C++ Programming\\main.cpp" /Fo:"D:\\C++ Programming\\main.obj" /Fe:"D:\\C++ Programming\\main.exe"',
    ),
  );
  assert.equal(lines.at(-1), '"D:\\C++ Programming\\main.exe"');
});

test('compiles C sources as C with MSVC', () => {
  const script = cppBuildScript(
    { kind: 'msvc', vcvars: VCVARS, toolsDir: VC_TOOLS },
    { source: 'D:\\src\\main.c', output: 'D:\\src\\main.exe', language: 'c' },
  );
  assert.ok(
    script.includes(
      'cl /nologo /EHsc /std:c17 "D:\\src\\main.c" /Fo:"D:\\src\\main.obj" /Fe:"D:\\src\\main.exe"',
    ),
  );
});

test('builds a gcc script for C++ and a gcc script for C', () => {
  const cpp = cppBuildScript(
    { kind: 'gnu' },
    { source: 'D:\\src\\main.cpp', output: 'D:\\src\\main.exe', language: 'cpp' },
  );
  assert.ok(cpp.includes('g++ -std=c++20 -g "D:\\src\\main.cpp" -o "D:\\src\\main.exe"'));
  const c = cppBuildScript(
    { kind: 'gnu' },
    { source: 'D:\\src\\main.c', output: 'D:\\src\\main.exe', language: 'c' },
  );
  assert.ok(c.includes('gcc -std=c17 -g "D:\\src\\main.c" -o "D:\\src\\main.exe"'));
});

test('builds a clang script for C++', () => {
  const script = cppBuildScript(
    { kind: 'clang' },
    { source: 'D:\\src\\main.cpp', output: 'D:\\src\\main.exe', language: 'cpp' },
  );
  assert.ok(script.includes('clang++ -std=c++20 -g "D:\\src\\main.cpp" -o "D:\\src\\main.exe"'));
});

test('a failed compile does not run the previous binary', () => {
  const script = cppBuildScript(
    { kind: 'gnu' },
    { source: 'D:\\src\\main.cpp', output: 'D:\\src\\main.exe', language: 'cpp' },
  );
  const lines = script.split('\n');
  const compileIndex = lines.findIndex((line) => line.startsWith('g++'));
  const guardIndex = lines.findIndex(
    (line, index) => index > compileIndex && line === 'if errorlevel 1 exit /b 1',
  );
  assert.ok(compileIndex >= 0);
  assert.ok(guardIndex > compileIndex);
  assert.equal(lines.at(-1), '"D:\\src\\main.exe"');
});

test('runs the generated script through cmd so it works from any shell', () => {
  assert.equal(
    cppRunCommand('C:\\Users\\dev\\AppData\\Local\\Temp\\him-cpp-run-abc.cmd'),
    'cmd /c "C:\\Users\\dev\\AppData\\Local\\Temp\\him-cpp-run-abc.cmd"',
  );
});

test('lists the LLVM install locations clangd is usually found in', () => {
  const candidates = clangdInstallCandidates({
    ProgramFiles: PROGRAM_FILES,
    'ProgramFiles(x86)': PROGRAM_FILES_X86,
    LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local',
  });
  assert.ok(candidates.includes(path.join(PROGRAM_FILES, 'LLVM', 'bin', 'clangd.exe')));
  assert.ok(candidates.includes(path.join(PROGRAM_FILES_X86, 'LLVM', 'bin', 'clangd.exe')));
  assert.ok(
    candidates.includes(
      path.join('C:\\Users\\dev\\AppData\\Local', 'Programs', 'LLVM', 'bin', 'clangd.exe'),
    ),
  );
});

test('points clangd at the MSVC driver so it can resolve Windows headers', () => {
  assert.deepEqual(msvcQueryDriverArgs(msvcProbe()), [
    `--query-driver=${path.join(VC_TOOLS, 'MSVC', '*', 'bin', 'Hostx64', 'x64', 'cl.exe')}`,
  ]);
});

test('adds no clangd arguments when MSVC is absent', () => {
  assert.deepEqual(
    msvcQueryDriverArgs({
      platform: 'win32',
      env: {},
      exists: () => false,
      onPath: () => false,
      readDir: () => [],
    }),
    [],
  );
});
