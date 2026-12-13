import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cmakeBuildAndRunScript,
  detectGameLibsFromSource,
  detectGameProject,
  linkerFlagsForGameLibs,
} from '../electron/gameDevCore.ts';
import { cppBuildScript } from '../electron/cppToolchain.ts';

test('detectGameLibsFromSource detects raylib, SDL2, SFML, GLFW, and OpenGL includes', () => {
  const src = `
    #include <iostream>
    #include "raylib.h"
    #include <SDL2/SDL.h>
    #include <SFML/Graphics.hpp>
    #include <GLFW/glfw3.h>
  `;
  assert.deepEqual(detectGameLibsFromSource(src), ['raylib', 'sdl2', 'sfml', 'glfw']);
});

test('linkerFlagsForGameLibs returns gnu and msvc linker flags', () => {
  assert.deepEqual(linkerFlagsForGameLibs(['raylib'], 'gnu'), [
    '-lraylib',
    '-lopengl32',
    '-lgdi32',
    '-lwinmm',
  ]);
  assert.deepEqual(linkerFlagsForGameLibs(['sdl2'], 'msvc'), ['SDL2.lib', 'SDL2main.lib']);
});

test('cppBuildScript appends includeDirs, libDirs, and linkerArgs', () => {
  const script = cppBuildScript(
    { kind: 'gnu' },
    {
      source: 'D:\\Game\\main.cpp',
      output: 'D:\\Game\\main.exe',
      language: 'cpp',
      includeDirs: ['D:\\SDK\\include'],
      libDirs: ['D:\\SDK\\lib'],
      linkerArgs: ['-lraylib', '-lopengl32'],
    },
  );
  assert.match(script, /-I"D:\\SDK\\include"/);
  assert.match(script, /-L"D:\\SDK\\lib"/);
  assert.match(script, /-lraylib -lopengl32/);
});

test('cmakeBuildAndRunScript configures, builds, and runs built exe', () => {
  const script = cmakeBuildAndRunScript('D:\\Game', 'D:\\Game\\.him-build');
  assert.match(script, /cmake -S "D:\\Game" -B "D:\\Game\\\.him-build"/);
  assert.match(script, /cmake --build "D:\\Game\\\.him-build"/);
  assert.match(script, /"!\w+!"/);
});

test('detectGameProject finds nearest CMake or Godot project inside workspace', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'him-gamedev-'));
  try {
    const sub = path.join(root, 'MyGame', 'src');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(root, 'MyGame', 'CMakeLists.txt'), 'project(MyGame)\n', 'utf8');
    const active = path.join(sub, 'main.cpp');
    fs.writeFileSync(active, 'int main(){}', 'utf8');

    const detected = detectGameProject(root, active);
    assert.deepEqual(detected, {
      kind: 'cmake',
      label: 'CMake C/C++ project',
      projectDir: path.join(root, 'MyGame'),
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
