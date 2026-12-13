import type { Problem } from '../types';

function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '');
}

function resolveDiagnosticPath(rawPath: string, fallbackPath?: string, workspace?: string | null): string {
  const cleaned = rawPath.trim();
  if (cleaned === '<stdin>' || cleaned === 'stdin' || cleaned === '-') {
    return fallbackPath || cleaned;
  }
  const normalized = cleaned.replaceAll('\\', '/');
  if (/^[A-Za-z]:\//.test(normalized) || normalized.startsWith('/')) {
    return normalized;
  }
  if (fallbackPath) {
    const fb = fallbackPath.replaceAll('\\', '/');
    const fbBase = fb.split('/').pop()?.toLowerCase();
    const rawBase = normalized.split('/').pop()?.toLowerCase();
    if (fbBase && rawBase && fbBase === rawBase) return fb;
  }
  if (workspace) {
    const root = workspace.replaceAll('\\', '/').replace(/\/+$/, '');
    return `${root}/${normalized.replace(/^\.\//, '')}`;
  }
  return normalized;
}

const GCC_CLANG_LINE =
  /^(.+?):(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.+)$/i;
const GCC_LINE_NO_COL =
  /^(.+?):(\d+):\s*(fatal error|error|warning|note):\s*(.+)$/i;
const MSVC_LINE =
  /^(.+?)\((\d+)(?:,(\d+))?\)\s*:\s*(fatal error|error|warning)\s+[A-Z]+\d+\s*:\s*(.+)$/i;
const PYTHON_FILE_LINE = /^\s*File\s+"([^"]+)",\s+line\s+(\d+)/;

/**
 * Parses GCC/g++, Clang/clang++, MSVC cl.exe, and Python traceback diagnostics
 * into structured Problems for the Problems panel and Monaco markers.
 */
export function parseCompilerDiagnostics(
  output: string,
  options: {
    fallbackPath?: string;
    workspace?: string | null;
    includeNotes?: boolean;
    source?: string;
  } = {},
): Problem[] {
  const clean = stripAnsi(output).replace(/\r\n/g, '\n');
  const lines = clean.split('\n');
  const problems: Problem[] = [];
  const seen = new Set<string>();

  const pushProblem = (
    rawFile: string,
    lineNum: number,
    colNum: number,
    level: string,
    message: string,
    source = options.source || 'compiler',
  ) => {
    const lowerLevel = level.toLowerCase();
    if (lowerLevel === 'note' && !options.includeNotes) return;
    const severity =
      lowerLevel === 'warning' ? 2 : lowerLevel === 'note' ? 3 : 1;
    const path = resolveDiagnosticPath(rawFile, options.fallbackPath, options.workspace);
    const line = Math.max(1, lineNum);
    const column = Math.max(1, colNum);
    const msg = message.trim();
    if (!msg) return;
    const key = `${path.toLowerCase()}:${line}:${column}:${severity}:${msg}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ path, line, column, message: msg, severity, source });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    const msvc = MSVC_LINE.exec(line);
    if (msvc) {
      pushProblem(
        msvc[1],
        Number(msvc[2]),
        msvc[3] ? Number(msvc[3]) : 1,
        msvc[4],
        msvc[5],
        options.source || 'msvc',
      );
      continue;
    }

    const gcc = GCC_CLANG_LINE.exec(line);
    if (gcc) {
      pushProblem(
        gcc[1],
        Number(gcc[2]),
        Number(gcc[3]),
        gcc[4],
        gcc[5],
        options.source || 'g++',
      );
      continue;
    }

    const gccNoCol = GCC_LINE_NO_COL.exec(line);
    if (gccNoCol) {
      pushProblem(
        gccNoCol[1],
        Number(gccNoCol[2]),
        1,
        gccNoCol[3],
        gccNoCol[4],
        options.source || 'g++',
      );
      continue;
    }

    const py = PYTHON_FILE_LINE.exec(line);
    if (py) {
      // Find the trailing Exception line in this Python traceback block.
      let errMsg = 'Python error';
      for (let j = i + 1; j < Math.min(lines.length, i + 8); j += 1) {
        const candidate = lines[j].trim();
        if (!candidate || candidate.startsWith('File ') || candidate.startsWith('Traceback')) {
          continue;
        }
        if (/^[A-Za-z_]\w*(?:Error|Exception|Warning)?\s*:/.test(candidate)) {
          errMsg = candidate;
        }
      }
      pushProblem(py[1], Number(py[2]), 1, 'error', errMsg, options.source || 'python');
    }
  }

  return problems;
}
