import { create } from 'zustand';
import type { GitStatus, Mode } from '@shared/types';
import { him, cleanErrorMessage } from '../lib/bridge';
import { basename } from '../lib/utils';
import { useConfigStore } from './config';
import { toast } from './toast';

function workspaceLabel(path: string | null): string {
  if (!path) return 'No workspace';
  return basename(path) || path;
}

interface CoreStore {
  booted: boolean;
  bootError?: string;
  mode: Mode;
  workspace: string | null;
  git: GitStatus | null;
  workspaceFiles: string[];
  fsRevision: number;
  settingsOpen: boolean;
  helpOpen: boolean;
  setHelpOpen(open: boolean): void;
  newFileRequested: boolean;
  requestNewFile(requested: boolean): void;
  quickOpen: boolean;
  quickOpenPrefix: string;
  setBooted(booted: boolean, error?: string): void;
  setMode(mode: Mode): void;
  setWorkspace(path: string | null): void;
  setGit(git: GitStatus | null): void;
  setWorkspaceFiles(files: string[]): void;
  bumpFs(): void;
  setSettingsOpen(open: boolean): void;
  setQuickOpen(open: boolean, prefix?: string): void;
  refreshGit(): Promise<void>;
  refreshWorkspaceFiles(): Promise<void>;
}

export const useCoreStore = create<CoreStore>()((set, get) => ({
  booted: false,
  bootError: undefined,
  mode: 'agent',
  workspace: null,
  git: null,
  workspaceFiles: [],
  fsRevision: 0,
  settingsOpen: false,
  helpOpen: false,
  setHelpOpen: (helpOpen) => set({ helpOpen }),
  newFileRequested: false,
  requestNewFile: (newFileRequested) => set({ newFileRequested }),
  quickOpen: false,
  quickOpenPrefix: '',
  setBooted: (booted, error) => set({ booted, bootError: error }),
  setMode: (mode) => {
    const disabled = useConfigStore.getState().config?.prefs.disableAgentMode === true;
    const nextMode: Mode = disabled ? 'ide' : mode;
    set({ mode: nextMode });
    useConfigStore.getState().setPrefs({ mode: nextMode });
  },
  setWorkspace: (path) => set({ workspace: path, git: null, workspaceFiles: [] }),
  setGit: (git) => set({ git }),
  setWorkspaceFiles: (files) => set({ workspaceFiles: files }),
  bumpFs: () => set((state) => ({ fsRevision: state.fsRevision + 1 })),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setQuickOpen: (open, prefix = '') =>
    set({ quickOpen: open, quickOpenPrefix: open ? prefix : '' }),
  refreshGit: async () => {
    const workspace = get().workspace;
    if (!workspace) {
      set({ git: null });
      return;
    }
    try {
      const git = await him.git.status(workspace);
      set({ git });
    } catch (error) {
      set({ git: null });
      toast('error', cleanErrorMessage(error), 'Git status failed');
    }
  },
  refreshWorkspaceFiles: async () => {
    const workspace = get().workspace;
    if (!workspace) {
      set({ workspaceFiles: [] });
      return;
    }
    try {
      const files = await him.fs.listFiles(workspace, 5000);
      if (get().workspace === workspace) set({ workspaceFiles: files });
    } catch {
      if (get().workspace === workspace) set({ workspaceFiles: [] });
    }
  },
}));

export function useWorkspaceName(): string {
  return useCoreStore((state) => workspaceLabel(state.workspace));
}

export function useWorkspacePath(): string | null {
  return useCoreStore((state) => state.workspace);
}
