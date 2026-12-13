import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { GameProjectInfo } from '../shared/types.ts';

export type GameLibId = 'raylib' | 'sdl2' | 'sdl3' | 'sfml' | 'glfw' | 'opengl';

export interface GameDevConfig {
  buildCommand?: string;
  runCommand?: string;
  includeDirs?: string[];
  libDirs?: string[];
  libs?: string[];
}

export function detectGameLibsFromSource(sourceText: string): GameLibId[] {
  const libs: GameLibId[] = [];
  const add = (id: GameLibId) => {
    if (!libs.includes(id)) libs.push(id);
  };
  if (/^\s*#\s*include\s*[<"]raylib\.h[>"]/m.test(sourceText)) add('raylib');
  if (/^\s*#\s*include\s*[<"](?:SDL2\/)?SDL\.h[>"]/m.test(sourceText)) add('sdl2');
  if (/^\s*#\s*include\s*[<"]SDL3\/SDL\.h[>"]/m.test(sourceText)) add('sdl3');
  if (/^\s*#\s*include\s*[<"]SFML\/[A-Za-z0-9_]+\.hpp[>"]/m.test(sourceText)) add('sfml');
  if (/^\s*#\s*include\s*[<"]GLFW\/glfw3\.h[>"]/m.test(sourceText)) add('glfw');
  if (/^\s*#\s*include\s*[<"](?:GL\/gl|glad\/glad|GL\/glew)\.h[>"]/m.test(sourceText)) add('opengl');
  return libs;
}

export function linkerFlagsForGameLibs(
  libs: GameLibId[],
  toolchainKind: 'gnu' | 'clang' | 'msvc',
): string[] {
  const flags: string[] = [];
  const pushAll = (items: string[]) => {
    for (const item of items) {
      if (!flags.includes(item)) flags.push(item);
    }
  };
  if (toolchainKind === 'msvc') {
    for (const lib of libs) {
      if (lib === 'raylib') pushAll(['raylib.lib', 'opengl32.lib', 'gdi32.lib', 'winmm.lib', 'user32.lib', 'shell32.lib']);
      else if (lib === 'sdl2') pushAll(['SDL2.lib', 'SDL2main.lib']);
      else if (lib === 'sdl3') pushAll(['SDL3.lib']);
      else if (lib === 'sfml') pushAll(['sfml-graphics.lib', 'sfml-window.lib', 'sfml-system.lib', 'sfml-audio.lib']);
      else if (lib === 'glfw') pushAll(['glfw3.lib', 'opengl32.lib', 'gdi32.lib', 'user32.lib']);
      else if (lib === 'opengl') pushAll(['opengl32.lib', 'gdi32.lib', 'user32.lib']);
    }
    return flags;
  }
  for (const lib of libs) {
    if (lib === 'raylib') pushAll(['-lraylib', '-lopengl32', '-lgdi32', '-lwinmm']);
    else if (lib === 'sdl2') pushAll(['-lSDL2main', '-lSDL2']);
    else if (lib === 'sdl3') pushAll(['-lSDL3']);
    else if (lib === 'sfml') pushAll(['-lsfml-graphics', '-lsfml-window', '-lsfml-system', '-lsfml-audio']);
    else if (lib === 'glfw') pushAll(['-lglfw3', '-lopengl32', '-lgdi32']);
    else if (lib === 'opengl') pushAll(['-lopengl32', '-lgdi32']);
  }
  return flags;
}

export function readGameDevConfig(workspaceRoot: string): GameDevConfig | null {
  try {
    const configPath = path.join(workspaceRoot, '.him', 'gamedev.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    const toStringArray = (val: unknown) =>
      Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : undefined;
    return {
      buildCommand: typeof raw.buildCommand === 'string' ? raw.buildCommand : undefined,
      runCommand: typeof raw.runCommand === 'string' ? raw.runCommand : undefined,
      includeDirs: toStringArray(raw.includeDirs),
      libDirs: toStringArray(raw.libDirs),
      libs: toStringArray(raw.libs),
    };
  } catch {
    return null;
  }
}

export function cmakeBuildAndRunScript(projectDir: string, buildDir: string): string {
  return [
    '@echo off',
    'setlocal EnableDelayedExpansion',
    `if not exist "${buildDir}\\CMakeCache.txt" (`,
    `  cmake -S "${projectDir}" -B "${buildDir}"`,
    '  if errorlevel 1 exit /b 1',
    ')',
    `cmake --build "${buildDir}"`,
    'if errorlevel 1 exit /b 1',
    'set "EXE="',
    `for /r "${buildDir}" %%F in (*.exe) do (`,
    '  echo "%%F" | findstr /i "\\CMakeFiles\\" >nul',
    '  if errorlevel 1 (',
    '    set "EXE=%%F"',
    '  )',
    ')',
    'if not defined EXE (',
    '  echo Build succeeded, but no executable was found in the build folder.',
    '  exit /b 1',
    ')',
    '"!EXE!"',
  ].join('\n');
}

export function commandOnPath(command: string): boolean {
  try {
    const probe = process.platform === 'win32' ? 'where.exe' : 'which';
    return spawnSync(probe, [command], { windowsHide: true, stdio: 'ignore' }).status === 0;
  } catch {
    return false;
  }
}

export function findLoveExecutable(): string | null {
  if (commandOnPath('love')) return 'love';
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'LOVE', 'love.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'LOVE', 'love.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

export function findGodotExecutable(): string | null {
  if (commandOnPath('godot')) return 'godot';
  if (commandOnPath('godot4')) return 'godot4';
  return null;
}

function isInsideRoot(candidate: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function detectGameProject(
  workspaceRoot: string,
  activeFilePath?: string,
): GameProjectInfo | null {
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) return null;
  const resolvedRoot = path.resolve(workspaceRoot);
  let cursor =
    activeFilePath && isInsideRoot(activeFilePath, resolvedRoot)
      ? path.dirname(path.resolve(activeFilePath))
      : resolvedRoot;

  while (isInsideRoot(cursor, resolvedRoot)) {
    const customConfig = readGameDevConfig(cursor);
    if (customConfig && (customConfig.runCommand || customConfig.buildCommand)) {
      return {
        kind: 'custom',
        label: 'Custom project (.him/gamedev.json)',
        projectDir: cursor,
      };
    }
    if (fs.existsSync(path.join(cursor, 'CMakeLists.txt'))) {
      return {
        kind: 'cmake',
        label: 'CMake C/C++ project',
        projectDir: cursor,
      };
    }
    if (fs.existsSync(path.join(cursor, 'project.godot'))) {
      return {
        kind: 'godot',
        label: 'Godot project',
        projectDir: cursor,
      };
    }
    try {
      const entries = fs.readdirSync(cursor);
      const csproj = entries.find((entry) => entry.toLowerCase().endsWith('.csproj'));
      if (csproj) {
        return {
          kind: 'dotnet',
          label: `.NET / C# project (${csproj})`,
          projectDir: cursor,
        };
      }
    } catch {
      // ignore
    }
    if (
      fs.existsSync(path.join(cursor, 'main.lua')) &&
      (fs.existsSync(path.join(cursor, 'conf.lua')) || findLoveExecutable() !== null)
    ) {
      return {
        kind: 'love2d',
        label: 'LÖVE2D project',
        projectDir: cursor,
      };
    }
    if (cursor === resolvedRoot) break;
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return null;
}
