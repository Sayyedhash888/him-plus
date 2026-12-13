export interface RunnableTab {
  language: string;
  path: string;
}

const HEADER_EXTENSIONS = new Set(['.h', '.hpp', '.hh', '.hxx']);

function quoteArg(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

export function pythonRunCommand(filePath: string): string {
  return `python ${quoteArg(filePath)}`;
}

export function luaRunCommand(filePath: string): string {
  return `lua ${quoteArg(filePath)}`;
}

export function runCommandForTab(tab: RunnableTab): string | null {
  if (tab.language === 'python') return pythonRunCommand(tab.path);
  if (tab.language === 'lua') return luaRunCommand(tab.path);
  return null;
}

/** C/C++ runs are prepared by the main process, so only Python/Lua have a command here. */
export function isRunnableTab(tab: RunnableTab): boolean {
  if (tab.language === 'python' || tab.language === 'lua') return true;
  if (tab.language !== 'c' && tab.language !== 'cpp') return false;
  const name = tab.path.replaceAll('\\', '/').split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  return dot >= 0 && !HEADER_EXTENSIONS.has(name.slice(dot).toLowerCase());
}
