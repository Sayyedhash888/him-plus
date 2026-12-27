import { create } from 'zustand';
import type { Problem } from '../types';
import type { EditorTab } from '../types';
import type { NotebookData } from '@shared/types';
import { normalizeAutoSaveDelayMs } from '@shared/autoSave';
import { him, cleanErrorMessage } from '../lib/bridge';
import { basename, languageForPath, relativeTo } from '../lib/utils';
import { isImageFilePath } from '../lib/imagePath';
import { audioMimeForPath, isPdfFilePath } from '../lib/audioPath';
import { useConfigStore } from './config';
import { useCoreStore } from './core';
import { toast } from './toast';

export interface RevealRequest {
  path: string;
  line: number;
  column: number;
  nonce: number;
}

export interface TerminalCommandRequest {
  id: number;
  command: string;
  newTerminal: boolean;
}

interface EditorStore {
  tabs: EditorTab[];
  activePath: string | null;
  splitPath: string | null;
  activeGroup: 'primary' | 'split';
  reveal: RevealRequest | null;
  problems: Problem[];
  monacoProblems: Problem[];
  lspDiagnostics: Record<string, Problem[]>;
  compilerProblems: Record<string, Problem[]>;
  cursor: { line: number; column: number };
  sidebarView: 'explorer' | 'search' | 'git' | 'debug' | 'extensions';
  sidebarOpen: boolean;
  aiPanelOpen: boolean;
  bottomOpen: boolean;
  bottomTab: 'terminal' | 'output' | 'problems';
  bottomHeight: number;
  lastTerminal: { command: string; cwd: string; output: string; code: number | null } | null;
  terminalCommandRequest: TerminalCommandRequest | null;
  openFile(path: string, options?: { line?: number; column?: number; side?: boolean }): Promise<boolean>;
  openSplit(path?: string): Promise<void>;
  closeSplit(): void;
  setActiveGroup(group: 'primary' | 'split'): void;
  openDiff(path: string, original: string, modified: string): void;
  closeTab(path: string, remember?: boolean): void;
  recentlyClosed: string[];
  reopenClosed(): Promise<void>;
  cycleTab(direction: 1 | -1): void;
  closeTabsUnder(path: string): void;
  updatePath(oldPath: string, newPath: string): void;
  updatePathPrefix(oldPrefix: string, newPrefix: string): void;
  closeAll(): void;
  setActive(path: string): void;
  updateContent(path: string, content: string): void;
  updateNotebook(path: string, notebook: NotebookData): void;
  save(path?: string): Promise<boolean>;
  saveAll(): Promise<boolean>;
  reloadFromDisk(path: string, force?: boolean): Promise<void>;
  setReveal(path: string, line: number, column?: number): void;
  clearReveal(): void;
  setMonacoProblems(problems: Problem[]): void;
  setLspDiagnostics(path: string, problems: Problem[]): void;
  setCompilerProblems(path: string, problems: Problem[]): void;
  clearCompilerProblems(): void;
  setCursor(line: number, column: number): void;
  setSidebarView(view: EditorStore['sidebarView']): void;
  setSidebarOpen(open: boolean): void;
  toggleSidebar(): void;
  toggleAiPanel(): void;
  setAiPanelOpen(open: boolean): void;
  setBottomOpen(open: boolean): void;
  setBottomTab(tab: 'terminal' | 'output' | 'problems'): void;
  setBottomHeight(height: number): void;
  setLastTerminal(value: { command: string; cwd: string; output: string; code: number | null } | null): void;
  requestTerminalCommand(command: string, options?: { newTerminal?: boolean }): void;
  clearTerminalCommand(id: number): void;
}

function samePath(a: string, b: string): boolean {
  return a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();
}

function problemPathKey(filePath: string): string {
  return filePath.replaceAll('\\', '/').toLowerCase();
}

const autoSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearAutoSaveTimer(filePath: string): void {
  const key = problemPathKey(filePath);
  const existing = autoSaveTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    autoSaveTimers.delete(key);
  }
}

function clearAllAutoSaveTimers(): void {
  for (const timer of autoSaveTimers.values()) clearTimeout(timer);
  autoSaveTimers.clear();
}

function scheduleAutoSave(
  filePath: string,
  saveFn: (target: string) => Promise<boolean>,
  hasDirtyTab: (target: string) => boolean,
): void {
  clearAutoSaveTimer(filePath);
  const delayMs = normalizeAutoSaveDelayMs(useConfigStore.getState().config?.prefs.autoSaveDelayMs);
  if (delayMs <= 0) return;
  const key = problemPathKey(filePath);
  const timer = setTimeout(() => {
    autoSaveTimers.delete(key);
    if (hasDirtyTab(filePath)) {
      void saveFn(filePath);
    }
  }, delayMs);
  autoSaveTimers.set(key, timer);
}

function combineProblems(
  monacoProblems: Problem[],
  lspDiagnostics: Record<string, Problem[]>,
  compilerProblems: Record<string, Problem[]>,
): Problem[] {
  const merged: Problem[] = [...monacoProblems];
  for (const list of Object.values(lspDiagnostics)) merged.push(...list);
  for (const [key, list] of Object.entries(compilerProblems)) {
    // Prefer live LSP diagnostics if the language server already reported for this file.
    if (lspDiagnostics[key]?.length) continue;
    merged.push(...list);
  }
  return merged.sort(
    (a, b) =>
      a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column,
  );
}

export const useEditorStore = create<EditorStore>()((set, get) => ({
  tabs: [],
  activePath: null,
  splitPath: null,
  activeGroup: 'primary',
  reveal: null,
  problems: [],
  monacoProblems: [],
  lspDiagnostics: {},
  compilerProblems: {},
  cursor: { line: 1, column: 1 },
  sidebarView: 'explorer',
  sidebarOpen: true,
  aiPanelOpen: localStorage.getItem('him.showChat') === 'true',
  bottomOpen: false,
  bottomTab: 'terminal',
  bottomHeight: 250,
  lastTerminal: null,
  terminalCommandRequest: null,
  openDiff: (filePath, original, modified) => {
    const diffPath = `${filePath}::diff`;
    const existing = get().tabs.find((tab) => samePath(tab.path, diffPath));
    const tab: EditorTab = {
      path: diffPath,
      name: `${basename(filePath)} (diff)`,
      language: languageForPath(filePath),
      content: '',
      savedContent: '',
      dirty: false,
      kind: 'diff',
      diffOriginal: original,
      diffModified: modified,
    };
    if (existing) {
      set((state) => ({
        tabs: state.tabs.map((item) => (samePath(item.path, diffPath) ? tab : item)),
        activePath: diffPath,
      }));
    } else {
      set((state) => ({ tabs: [...state.tabs, tab], activePath: diffPath }));
    }
  },
  openFile: async (path, options) => {
    const openSide = options?.side === true;
    const applyOpenedTab = (tabPath: string, line?: number, column?: number) => {
      if (openSide) {
        set((state) => ({
          splitPath: tabPath,
          activeGroup: 'split',
          activePath: state.activePath || tabPath,
        }));
      } else if (get().activeGroup === 'split' && get().splitPath) {
        set({ splitPath: tabPath });
      } else {
        set({ activePath: tabPath });
      }
      if (line) get().setReveal(tabPath, line, column);
    };

    const existing = get().tabs.find((tab) => samePath(tab.path, path));
    if (existing) {
      applyOpenedTab(existing.path, options?.line, options?.column);
      return true;
    }
    try {
      if (isPdfFilePath(path)) {
        const bytes = await him.fs.readBinary(path);
        const tab: EditorTab = {
          path,
          name: basename(path),
          language: 'pdf',
          content: '',
          savedContent: '',
          dirty: false,
          kind: 'pdf',
          pdfBytes: bytes,
        };
        set((state) => ({ tabs: [...state.tabs, tab] }));
        applyOpenedTab(tab.path);
        return true;
      }
      const audioMime = audioMimeForPath(path);
      if (audioMime) {
        const bytes = await him.fs.readBinary(path);
        const blobCopy = new Uint8Array(bytes.byteLength);
        blobCopy.set(bytes);
        const audioUrl = URL.createObjectURL(new Blob([blobCopy.buffer], { type: audioMime }));
        const tab: EditorTab = {
          path,
          name: basename(path),
          language: 'audio',
          content: '',
          savedContent: '',
          dirty: false,
          kind: 'audio',
          audioUrl,
          audioBytes: bytes.byteLength,
        };
        set((state) => ({ tabs: [...state.tabs, tab] }));
        applyOpenedTab(tab.path);
        return true;
      }
      if (isImageFilePath(path)) {
        const dataUrl = await him.fs.readImage(path);
        const tab: EditorTab = {
          path,
          name: basename(path),
          language: 'image',
          content: '',
          savedContent: '',
          dirty: false,
          kind: 'image',
          dataUrl,
        };
        set((state) => ({ tabs: [...state.tabs, tab] }));
        applyOpenedTab(tab.path);
        return true;
      }
      if (path.toLowerCase().endsWith('.ipynb')) {
        const notebook = await him.nb.open(path);
        if (notebook.warning) {
          toast('info', notebook.warning, 'Notebook');
        }
        const tab: EditorTab = {
          path,
          name: basename(path),
          language: 'json',
          content: '',
          savedContent: '',
          dirty: false,
          kind: 'notebook',
          notebook,
        };
        set((state) => ({ tabs: [...state.tabs, tab] }));
        applyOpenedTab(tab.path);
        return true;
      }
      const result = await him.fs.readFile(path);
      if (result.binary) {
        const tab: EditorTab = {
          path: result.path,
          name: basename(result.path),
          language: 'binary',
          content: '',
          savedContent: '',
          dirty: false,
          kind: 'binary',
          binarySize: result.size,
        };
        set((state) => ({ tabs: [...state.tabs, tab] }));
        applyOpenedTab(tab.path);
        return true;
      }
      const tab: EditorTab = {
        path: result.path,
        name: basename(result.path),
        language: languageForPath(result.path),
        content: result.content,
        savedContent: result.content,
        dirty: false,
      };
      set((state) => ({
        tabs: [...state.tabs, tab],
      }));
      applyOpenedTab(tab.path, options?.line, options?.column);
      return true;
    } catch (error) {
      toast('error', cleanErrorMessage(error), 'Could not open file');
      return false;
    }
  },
  openSplit: async (targetPath) => {
    const pathToOpen = targetPath || get().activePath;
    if (!pathToOpen) return;
    await get().openFile(pathToOpen, { side: true });
  },
  closeSplit: () => set({ splitPath: null, activeGroup: 'primary' }),
  setActiveGroup: (activeGroup) => set({ activeGroup }),
  recentlyClosed: [],
  cycleTab: (direction) => {
    const { tabs, activeGroup, activePath, splitPath } = get();
    if (!tabs.length) return;
    const split = activeGroup === 'split' && splitPath;
    const index = tabs.findIndex(tab => tab.path === (split || activePath));
    const next = tabs[(index + direction + tabs.length) % tabs.length];
    set(split ? { splitPath: next.path } : { activePath: next.path });
  },
  reopenClosed: async () => {
    const { recentlyClosed, tabs } = get();
    const index = recentlyClosed.findIndex(path => !tabs.some(tab => samePath(tab.path, path)));
    set({ recentlyClosed: index < 0 ? [] : recentlyClosed.slice(index + 1) });
    if (index < 0) {
      toast('info', 'No recently closed files in this workspace.');
      return;
    }
    await get().openFile(recentlyClosed[index]);
  },
  closeTab: (path, remember = false) => {
    const closing = get().tabs.find((tab) => samePath(tab.path, path));
    if (closing?.kind === 'notebook') void him.nb.dispose(closing.path).catch(() => undefined);
    if (closing?.kind === 'audio' && closing.audioUrl) URL.revokeObjectURL(closing.audioUrl);
    set((state) => {
      const index = state.tabs.findIndex((tab) => samePath(tab.path, path));
      if (index === -1) return state;
      const tabs = state.tabs.filter((tab) => !samePath(tab.path, path));
      let activePath = state.activePath;
      if (activePath && samePath(activePath, path)) {
        activePath = tabs[Math.min(index, tabs.length - 1)]?.path || null;
      }
      let splitPath = state.splitPath;
      let activeGroup = state.activeGroup;
      if (splitPath && samePath(splitPath, path)) {
        splitPath = null;
        activeGroup = 'primary';
      }
      clearAutoSaveTimer(path);
      const nextCompiler = { ...state.compilerProblems };
      delete nextCompiler[problemPathKey(path)];
      return {
        tabs,
        recentlyClosed: remember && closing && closing.kind !== 'diff'
          ? [closing.path, ...state.recentlyClosed.filter(p => !samePath(p, path))].slice(0, 30)
          : state.recentlyClosed,
        activePath,
        splitPath,
        activeGroup,
        compilerProblems: nextCompiler,
        problems: combineProblems(state.monacoProblems, state.lspDiagnostics, nextCompiler),
        reveal: state.reveal && samePath(state.reveal.path, path) ? null : state.reveal,
      };
    });
  },
  closeAll: () => {
    clearAllAutoSaveTimers();
    for (const tab of get().tabs) {
      if (tab.kind === 'notebook') void him.nb.dispose(tab.path).catch(() => undefined);
      if (tab.kind === 'audio' && tab.audioUrl) URL.revokeObjectURL(tab.audioUrl);
    }
    set((state) => ({
      tabs: [],
      recentlyClosed: [],
      activePath: null,
      splitPath: null,
      activeGroup: 'primary',
      reveal: null,
      compilerProblems: {},
      problems: combineProblems(state.monacoProblems, state.lspDiagnostics, {}),
    }));
  },
  closeTabsUnder: (path) => {
    set((state) => {
      const normalized = path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
      const tabs = state.tabs.filter((tab) => {
        const tabNorm = tab.path.replaceAll('\\', '/').toLowerCase();
        const under = tabNorm === normalized || tabNorm.startsWith(`${normalized}/`);
        if (under) clearAutoSaveTimer(tab.path);
        if (under && tab.kind === 'audio' && tab.audioUrl) URL.revokeObjectURL(tab.audioUrl);
        return !under;
      });
      const activePath =
        state.activePath && tabs.some((tab) => samePath(tab.path, state.activePath!))
          ? state.activePath
          : tabs[tabs.length - 1]?.path || null;
      const splitPath =
        state.splitPath && tabs.some((tab) => samePath(tab.path, state.splitPath!))
          ? state.splitPath
          : null;
      return {
        tabs,
        activePath,
        splitPath,
        activeGroup: splitPath ? state.activeGroup : 'primary',
      };
    });
  },
  updatePath: (oldPath, newPath) => {
    clearAutoSaveTimer(oldPath);
    set((state) => {
      let activePath = state.activePath;
      let splitPath = state.splitPath;
      const tabs = state.tabs.map((tab) => {
        if (!samePath(tab.path, oldPath)) return tab;
        if (activePath && samePath(activePath, oldPath)) activePath = newPath;
        if (splitPath && samePath(splitPath, oldPath)) splitPath = newPath;
        return {
          ...tab,
          path: newPath,
          name: basename(newPath),
          language: languageForPath(newPath),
        };
      });
      return { tabs, activePath, splitPath };
    });
  },
  updatePathPrefix: (oldPrefix, newPrefix) => {
    const cleanOld = oldPrefix.replaceAll('\\', '/').replace(/\/+$/, '');
    const cleanNew = newPrefix.replaceAll('\\', '/').replace(/\/+$/, '');
    const oldLower = cleanOld.toLowerCase();
    const rewrite = (target: string): string | null => {
      const norm = target.replaceAll('\\', '/');
      const normLower = norm.toLowerCase();
      if (normLower === oldLower) return cleanNew;
      if (normLower.startsWith(`${oldLower}/`)) return `${cleanNew}${norm.slice(cleanOld.length)}`;
      return null;
    };
    set((state) => {
      let activePath = state.activePath;
      if (activePath) {
        const updated = rewrite(activePath);
        if (updated) activePath = updated;
      }
      let splitPath = state.splitPath;
      if (splitPath) {
        const updated = rewrite(splitPath);
        if (updated) splitPath = updated;
      }
      const tabs = state.tabs.map((tab) => {
        const updated = rewrite(tab.path);
        if (!updated) return tab;
        return {
          ...tab,
          path: updated,
          name: basename(updated),
          language: languageForPath(updated),
        };
      });
      return { tabs, activePath, splitPath };
    });
  },
  setActive: (path) => {
    const tab = get().tabs.find((item) => samePath(item.path, path));
    if (tab) set({ activePath: tab.path });
  },
  updateContent: (path, content) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        samePath(tab.path, path)
          ? { ...tab, content, dirty: content !== tab.savedContent }
          : tab,
      ),
    }));
    scheduleAutoSave(
      path,
      (target) => get().save(target),
      (target) => Boolean(get().tabs.find((tab) => samePath(tab.path, target))?.dirty),
    );
  },
  updateNotebook: (path, notebook) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        samePath(tab.path, path) ? { ...tab, notebook, dirty: true } : tab,
      ),
    }));
    scheduleAutoSave(
      path,
      (target) => get().save(target),
      (target) => Boolean(get().tabs.find((tab) => samePath(tab.path, target))?.dirty),
    );
  },
  save: async (path) => {
    const { activeGroup, activePath, splitPath } = get();
    const targetPath = path || (activeGroup === 'split' && splitPath) || activePath;
    if (!targetPath) return false;
    const tab = get().tabs.find((item) => samePath(item.path, targetPath));
    if (!tab) return false;
    clearAutoSaveTimer(tab.path);
    if (tab.kind === 'image' || tab.kind === 'diff') return true;
    if (tab.kind === 'notebook') {
      if (!tab.notebook) return false;
      try {
        await him.nb.save(tab.notebook);
        set((state) => ({
          tabs: state.tabs.map((item) =>
            item === tab ? { ...item, dirty: false } : item,
          ),
        }));
        useCoreStore.getState().bumpFs();
        void useCoreStore.getState().refreshGit();
        return !get().tabs.some(item => samePath(item.path, tab.path) && item.dirty);
      } catch (error) {
        toast('error', cleanErrorMessage(error), 'Save failed');
        return false;
      }
    }
    const core = useCoreStore.getState();
    const contentSnapshot = tab.content;
    try {
      await him.fs.writeFile(tab.path, contentSnapshot);
      set((state) => ({
        tabs: state.tabs.map((item) =>
          samePath(item.path, tab.path)
            ? {
                ...item,
                savedContent: contentSnapshot,
                dirty: item.content !== contentSnapshot,
              }
            : item,
        ),
      }));
      core.bumpFs();
      void core.refreshGit();
      return !get().tabs.some(item => samePath(item.path, tab.path) && item.dirty);
    } catch (error) {
      toast('error', cleanErrorMessage(error), 'Save failed');
      return false;
    }
  },
  saveAll: async () => {
    const dirtyTabs = get().tabs.filter((tab) => tab.dirty);
    for (const tab of dirtyTabs) {
      await get().save(tab.path);
    }
    return !get().tabs.some(tab => tab.dirty);
  },
  reloadFromDisk: async (path, force = false) => {
    const tab = get().tabs.find((item) => samePath(item.path, path));
    if (!tab) return;
    if (tab.dirty && !force) return;
    if (tab.kind === 'notebook' || tab.kind === 'diff') return;
    if (tab.kind === 'image') {
      try {
        const dataUrl = await him.fs.readImage(tab.path);
        set((state) => ({
          tabs: state.tabs.map((item) =>
            samePath(item.path, tab.path) ? { ...item, dataUrl } : item,
          ),
        }));
      } catch {
        // Keep the last preview if the image became unreadable.
      }
      return;
    }
    try {
      const result = await him.fs.readFile(tab.path);
      if (result.binary) return;
      set((state) => ({
        tabs: state.tabs.map((item) =>
          samePath(item.path, tab.path)
            ? {
                ...item,
                content: result.content,
                savedContent: result.content,
                dirty: false,
              }
            : item,
        ),
      }));
    } catch {
      // The file may have been deleted or moved; leave the editor buffer untouched.
    }
  },
  setReveal: (path, line, column = 1) => {
    set({ reveal: { path, line, column, nonce: Date.now() + Math.random() } });
  },
  clearReveal: () => {
    set({ reveal: null });
  },
  setMonacoProblems: (problems) =>
    set((state) => ({
      monacoProblems: problems,
      problems: combineProblems(problems, state.lspDiagnostics, state.compilerProblems),
    })),
  setLspDiagnostics: (path, problems) =>
    set((state) => {
      const key = problemPathKey(path);
      const next = { ...state.lspDiagnostics };
      if (problems.length > 0) next[key] = problems;
      else delete next[key];
      return {
        lspDiagnostics: next,
        problems: combineProblems(state.monacoProblems, next, state.compilerProblems),
      };
    }),
  setCompilerProblems: (path, problems) =>
    set((state) => {
      const key = problemPathKey(path);
      const next = { ...state.compilerProblems };
      if (problems.length > 0) next[key] = problems;
      else delete next[key];
      return {
        compilerProblems: next,
        problems: combineProblems(state.monacoProblems, state.lspDiagnostics, next),
      };
    }),
  clearCompilerProblems: () =>
    set((state) => ({
      compilerProblems: {},
      problems: combineProblems(state.monacoProblems, state.lspDiagnostics, {}),
    })),
  setCursor: (line, column) => {
    const current = get().cursor;
    if (current.line !== line || current.column !== column) set({ cursor: { line, column } });
  },
  setSidebarView: (sidebarView) => set({ sidebarView, sidebarOpen: true }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  toggleAiPanel: () => get().setAiPanelOpen(!get().aiPanelOpen),
  setAiPanelOpen: (open) => {
    set({ aiPanelOpen: open });
    localStorage.setItem('him.showChat', String(open));
  },
  setBottomOpen: (bottomOpen) => set({ bottomOpen }),
  setBottomTab: (bottomTab) => set({ bottomTab, bottomOpen: true }),
  setBottomHeight: (bottomHeight) => set({ bottomHeight }),
  setLastTerminal: (lastTerminal) => set({ lastTerminal }),
  requestTerminalCommand: (command, options) => {
    set({
      terminalCommandRequest: {
        id: Date.now() + Math.random(),
        command,
        newTerminal: options?.newTerminal === true,
      },
    });
  },
  clearTerminalCommand: (id) => {
    set((state) =>
      state.terminalCommandRequest?.id === id ? { terminalCommandRequest: null } : state,
    );
  },
}));

export function activeTabFrom(state: { tabs: EditorTab[]; activePath: string | null }): EditorTab | null {
  if (!state.activePath) return null;
  return state.tabs.find((tab) => samePath(tab.path, state.activePath!)) || null;
}

export function splitTabFrom(state: { tabs: EditorTab[]; splitPath: string | null }): EditorTab | null {
  if (!state.splitPath) return null;
  return state.tabs.find((tab) => samePath(tab.path, state.splitPath!)) || null;
}

export function relativeTabPath(root: string | null, path: string): string {
  return root ? relativeTo(root, path) : path;
}
