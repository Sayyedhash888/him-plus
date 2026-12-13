import { app, ipcMain } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CppRunResult } from '../shared/types';
import { cppRunCommand } from './cppToolchain';
import {
  cmakeBuildAndRunScript,
  commandOnPath,
  detectGameProject,
  findGodotExecutable,
  findLoveExecutable,
  readGameDevConfig,
} from './gameDevCore';

export * from './gameDevCore';

export function prepareGameProjectRun(
  workspaceRoot: string,
  activeFilePath?: string,
): CppRunResult {
  const project = detectGameProject(workspaceRoot, activeFilePath);
  if (!project) {
    return {
      ok: false,
      error: 'No CMake, Godot, LÖVE2D, .NET, or .him/gamedev.json project detected.',
    };
  }

  if (project.kind === 'custom') {
    const cfg = readGameDevConfig(project.projectDir);
    const lines = ['@echo off', `cd /d "${project.projectDir}"`];
    if (cfg?.buildCommand) lines.push(cfg.buildCommand, 'if errorlevel 1 exit /b 1');
    if (cfg?.runCommand) lines.push(cfg.runCommand);
    const digest = crypto.createHash('sha1').update(project.projectDir).digest('hex').slice(0, 12);
    const scriptPath = path.join(app.getPath('temp'), `him-gamedev-${digest}.cmd`);
    fs.writeFileSync(scriptPath, lines.join('\n'), 'utf8');
    return { ok: true, command: cppRunCommand(scriptPath), label: project.label };
  }

  if (project.kind === 'cmake') {
    if (!commandOnPath('cmake')) {
      return {
        ok: false,
        error: 'CMake is not on PATH. Install CMake (winget install Kitware.CMake) first.',
      };
    }
    const buildDir = path.join(project.projectDir, '.him-build');
    const script = cmakeBuildAndRunScript(project.projectDir, buildDir);
    const digest = crypto.createHash('sha1').update(project.projectDir).digest('hex').slice(0, 12);
    const scriptPath = path.join(app.getPath('temp'), `him-cmake-${digest}.cmd`);
    fs.writeFileSync(scriptPath, script, 'utf8');
    return { ok: true, command: cppRunCommand(scriptPath), label: project.label };
  }

  if (project.kind === 'godot') {
    const godot = findGodotExecutable();
    if (!godot) {
      return {
        ok: false,
        error: 'Godot executable not found on PATH (expected `godot` or `godot4`).',
      };
    }
    return {
      ok: true,
      command: `${godot} --path "${project.projectDir}"`,
      label: project.label,
    };
  }

  if (project.kind === 'love2d') {
    const love = findLoveExecutable();
    if (!love) {
      return {
        ok: false,
        error: 'LÖVE2D was not found. Install LÖVE (https://love2d.org) and add it to PATH.',
      };
    }
    return {
      ok: true,
      command: `${love === 'love' ? 'love' : `"${love}"`} "${project.projectDir}"`,
      label: project.label,
    };
  }

  if (!commandOnPath('dotnet')) {
    return {
      ok: false,
      error: '.NET SDK (`dotnet`) was not found on PATH.',
    };
  }
  return {
    ok: true,
    command: `dotnet run --project "${project.projectDir}"`,
    label: project.label,
  };
}

export function registerGameDevIpc(): void {
  ipcMain.handle('gamedev:detect', (_event, workspaceRoot: string, activeFilePath?: string) =>
    detectGameProject(workspaceRoot, activeFilePath),
  );
  ipcMain.handle('gamedev:prepareRun', (_event, workspaceRoot: string, activeFilePath?: string) =>
    prepareGameProjectRun(workspaceRoot, activeFilePath),
  );
}
