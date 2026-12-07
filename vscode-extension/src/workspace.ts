import * as vscode from 'vscode';
import path from 'node:path';

/**
 * Workspace access for the HIM+ agent tools and the chat panel.
 *
 * Everything here is confined to the open workspace folder: a path that resolves
 * outside it is refused rather than clamped, because a model that can be talked
 * into reading `C:\Users\...\AppData` is a data-exfiltration primitive.
 */

const MAX_FILE_CHARS = 60_000;
const MAX_LISTED_FILES = 250;
const MAX_SEARCH_RESULTS = 60;

const SEARCH_EXCLUDE =
  '**/{node_modules,.git,dist,dist-electron,release,out,coverage,.next,target,build}/**';

export function workspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || null;
}

export function requireWorkspaceRoot(): string {
  const root = workspaceRoot();
  if (!root) throw new Error('No workspace folder is open.');
  return root;
}

export function insideWorkspace(root: string, requested: string): string {
  const absolute = path.isAbsolute(requested)
    ? path.normalize(requested)
    : path.resolve(root, requested);
  const relative = path.relative(root, absolute);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Path is outside the workspace: ${requested}`);
  }
  return absolute;
}

export function toRelative(root: string, absolute: string): string {
  return path.relative(root, absolute).replaceAll('\\', '/');
}

export interface ReadOptions {
  startLine?: number;
  endLine?: number;
}

/**
 * Reads a text file, optionally a 1-based line range. A range keeps a large file
 * usable for the model without spending the whole context window on it.
 */
export async function readWorkspaceFile(
  relativePath: string,
  options: ReadOptions = {},
): Promise<string> {
  const root = requireWorkspaceRoot();
  const absolute = insideWorkspace(root, relativePath);
  const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(absolute));
  const text = new TextDecoder().decode(bytes);
  if (text.includes('\u0000')) throw new Error('That file appears to be binary.');

  const start = Math.max(1, Math.floor(options.startLine || 1));
  const end = options.endLine ? Math.max(start, Math.floor(options.endLine)) : 0;
  if (start === 1 && !end) {
    return text.length > MAX_FILE_CHARS
      ? `${text.slice(0, MAX_FILE_CHARS)}\n\n[truncated at ${MAX_FILE_CHARS.toLocaleString()} characters]`
      : text;
  }

  const lines = text.split(/\r?\n/);
  const slice = lines.slice(start - 1, end || undefined);
  const body = slice.join('\n');
  const label = end ? `lines ${start}-${Math.min(end, lines.length)}` : `from line ${start}`;
  const truncated = body.length > MAX_FILE_CHARS ? body.slice(0, MAX_FILE_CHARS) : body;
  return `${toRelative(root, absolute)} (${label} of ${lines.length})\n\n${truncated}${
    body.length > MAX_FILE_CHARS ? `\n\n[truncated at ${MAX_FILE_CHARS.toLocaleString()} characters]` : ''
  }`;
}

export async function listWorkspaceFiles(query = ''): Promise<string> {
  const root = requireWorkspaceRoot();
  const files = await vscode.workspace.findFiles(
    '**/*',
    '**/{node_modules,.git,dist,dist-electron,release,out,coverage,.next,target,build}/**',
    400,
  );
  const filter = query.trim().toLowerCase();
  return files
    .map((uri) => toRelative(root, uri.fsPath))
    .filter((file) => !filter || file.toLowerCase().includes(filter))
    .sort()
    .slice(0, MAX_LISTED_FILES)
    .join('\n');
}

export async function searchWorkspaceText(
  query: string,
  include = '',
  maxResults = MAX_SEARCH_RESULTS,
): Promise<string> {
  const root = requireWorkspaceRoot();
  if (!query.trim()) throw new Error('search_text requires a non-empty query.');
  const limit = Math.min(Math.max(1, maxResults || MAX_SEARCH_RESULTS), MAX_SEARCH_RESULTS);
  const needle = query.toLowerCase();

  const files = await vscode.workspace.findFiles(include || '**/*', SEARCH_EXCLUDE, 400);
  const found: string[] = [];
  for (const uri of files) {
    if (found.length >= limit) break;
    let text: string;
    try {
      text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    } catch {
      continue;
    }
    if (text.includes('\u0000') || text.length > 400_000) continue;
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      if (!lines[index].toLowerCase().includes(needle)) continue;
      found.push(
        `${toRelative(root, uri.fsPath)}:${index + 1}: ${lines[index].trim().slice(0, 200)}`,
      );
      if (found.length >= limit) break;
    }
  }

  if (!found.length) return `No matches for "${query}"${include ? ` in ${include}` : ''}.`;
  const header = `${found.length}${found.length >= limit ? '+' : ''} match(es) for "${query}"${
    include ? ` in ${include}` : ''
  }:`;
  return `${header}\n${found.join('\n')}`;
}

export function readActiveFile(): string {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return 'No active editor.';
  const root = workspaceRoot();
  const relative = root ? toRelative(root, editor.document.uri.fsPath) : editor.document.fileName;
  const text = editor.document.getText();
  const selection = editor.selection.isEmpty
    ? ''
    : `\nSelected lines ${editor.selection.start.line + 1}-${editor.selection.end.line + 1}:\n${editor.document.getText(editor.selection)}`;
  return `File: ${relative}\n\n${text.slice(0, MAX_FILE_CHARS)}${
    text.length > MAX_FILE_CHARS ? `\n\n[truncated at ${MAX_FILE_CHARS.toLocaleString()} characters]` : ''
  }${selection.slice(0, 4000)}`;
}

export interface SelectionContext {
  path: string;
  language: string;
  startLine: number;
  endLine: number;
  text: string;
}

/** The active editor's selection, or null when nothing is selected. */
export function activeSelection(): SelectionContext | null {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) return null;
  const root = workspaceRoot();
  return {
    path: root ? toRelative(root, editor.document.uri.fsPath) : editor.document.fileName,
    language: editor.document.languageId,
    startLine: editor.selection.start.line + 1,
    endLine: editor.selection.end.line + 1,
    text: editor.document.getText(editor.selection),
  };
}

/** Problems reported by language servers, newest file first, capped for the model. */
export function diagnosticsText(relativePath = '', limit = 40): string {
  const root = workspaceRoot();
  let entries: Array<[vscode.Uri, vscode.Diagnostic[]]>;
  if (relativePath) {
    const uri = vscode.Uri.file(insideWorkspace(requireWorkspaceRoot(), relativePath));
    entries = [[uri, vscode.languages.getDiagnostics(uri)]];
  } else {
    entries = vscode.languages.getDiagnostics();
  }
  const severity = ['error', 'warning', 'info', 'hint'];
  const lines: string[] = [];
  for (const [uri, diagnostics] of entries) {
    const file = root ? toRelative(root, uri.fsPath) : uri.fsPath;
    for (const diagnostic of diagnostics) {
      if (lines.length >= limit) break;
      lines.push(
        `${file}:${diagnostic.range.start.line + 1}:${diagnostic.range.start.character + 1} ` +
          `${severity[diagnostic.severity] ?? 'info'}: ${diagnostic.message.replace(/\s+/g, ' ')}`,
      );
    }
    if (lines.length >= limit) break;
  }
  return lines.length ? lines.join('\n') : 'No problems are reported.';
}

export async function openFileAt(relativePath: string, line = 0): Promise<void> {
  const root = requireWorkspaceRoot();
  const absolute = insideWorkspace(root, relativePath);
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(absolute));
  const editor = await vscode.window.showTextDocument(document, { preview: false });
  if (line > 0) {
    const position = new vscode.Position(Math.max(0, line - 1), 0);
    editor.selection = new vscode.Selection(position, position);
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
  }
}
