import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface ToolchainProbe {
  platform?: string;
  env?: Record<string, string | undefined>;
  exists?: (candidate: string) => boolean;
  onPath?: (command: string) => boolean;
  readDir?: (dir: string) => string[];
}

export type CppToolchain =
  | { kind: 'msvc'; vcvars: string; toolsDir: string }
  | { kind: 'gnu' }
  | { kind: 'clang' };

export interface CppBuildTarget {
  source: string;
  output: string;
  language: 'c' | 'cpp';
}

interface MsvcInstall {
  vcvars: string;
  toolsDir: string;
}

function defaultOnPath(command: string): boolean {
  try {
    const probe = process.platform === 'win32' ? 'where.exe' : 'which';
    const result = spawnSync(probe, [command], { windowsHide: true, stdio: 'ignore' });
    return result.status === 0;
  } catch {
    return false;
  }
}

function defaultReadDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function resolveProbe(probe: ToolchainProbe) {
  return {
    platform: probe.platform ?? process.platform,
    env: probe.env ?? (process.env as Record<string, string | undefined>),
    exists: probe.exists ?? ((candidate: string) => fs.existsSync(candidate)),
    onPath: probe.onPath ?? defaultOnPath,
    readDir: probe.readDir ?? defaultReadDir,
  };
}

function msvcInstallations(probe: ToolchainProbe = {}): MsvcInstall[] {
  const { platform, env, exists, readDir } = resolveProbe(probe);
  if (platform !== 'win32') return [];
  const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.ProgramW6432].filter(
    (root): root is string => typeof root === 'string' && root.trim() !== '',
  );
  const installs: MsvcInstall[] = [];
  for (const root of roots) {
    const vsRoot = path.join(root, 'Microsoft Visual Studio');
    for (const year of readDir(vsRoot)) {
      const yearRoot = path.join(vsRoot, year);
      for (const edition of readDir(yearRoot)) {
        const vcRoot = path.join(yearRoot, edition, 'VC');
        const vcvars = path.join(vcRoot, 'Auxiliary', 'Build', 'vcvars64.bat');
        if (exists(vcvars)) installs.push({ vcvars, toolsDir: path.join(vcRoot, 'Tools') });
      }
    }
  }
  return installs;
}

export function detectCppToolchain(probe: ToolchainProbe = {}): CppToolchain | null {
  const { platform, onPath } = resolveProbe(probe);
  if (platform !== 'win32') return null;
  if (onPath('g++')) return { kind: 'gnu' };
  if (onPath('clang++')) return { kind: 'clang' };
  const [msvc] = msvcInstallations(probe);
  return msvc ? { kind: 'msvc', vcvars: msvc.vcvars, toolsDir: msvc.toolsDir } : null;
}

export function cppBuildScript(toolchain: CppToolchain, target: CppBuildTarget): string {
  const { source, output, language } = target;
  const standard = language === 'c' ? 'c17' : 'c++20';
  const lines = ['@echo off'];
  if (toolchain.kind === 'msvc') {
    // cl drops its object file in the working directory unless /Fo says otherwise.
    const object = output.replace(/\.exe$/i, '.obj');
    lines.push(
      `call "${toolchain.vcvars}" >nul`,
      'if errorlevel 1 exit /b 1',
      `cl /nologo /EHsc /std:${standard} "${source}" /Fo:"${object}" /Fe:"${output}"`,
    );
  } else {
    const compiler =
      toolchain.kind === 'gnu'
        ? language === 'c'
          ? 'gcc'
          : 'g++'
        : language === 'c'
          ? 'clang'
          : 'clang++';
    lines.push(`${compiler} -std=${standard} -g "${source}" -o "${output}"`);
  }
  lines.push('if errorlevel 1 exit /b 1', `"${output}"`);
  return lines.join('\n');
}

/** `cmd /c` keeps the batch file working from cmd, PowerShell and pwsh alike. */
export function cppRunCommand(scriptPath: string): string {
  return `cmd /c "${scriptPath}"`;
}

export function clangdInstallCandidates(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): string[] {
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(
    (root): root is string => typeof root === 'string' && root.trim() !== '',
  );
  return roots.map((root) => {
    const base = root === env.LOCALAPPDATA ? path.join(root, 'Programs') : root;
    return path.join(base, 'LLVM', 'bin', 'clangd.exe');
  });
}

export function msvcQueryDriverArgs(probe: ToolchainProbe = {}): string[] {
  const [msvc] = msvcInstallations(probe);
  if (!msvc) return [];
  const driver = path.join(msvc.toolsDir, 'MSVC', '*', 'bin', 'Hostx64', 'x64', 'cl.exe');
  return [`--query-driver=${driver}`];
}
