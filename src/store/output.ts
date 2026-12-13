import { create } from 'zustand';
import { cleanErrorMessage, him } from '../lib/bridge';
import { parseCompilerDiagnostics } from '../lib/compilerDiagnostics';
import { activeTabFrom, useEditorStore } from './editor';

export type OutputChannel = 'runner' | 'debug';

export interface OutputEntry {
  id: string;
  stream: 'stdout' | 'stderr' | 'info';
  text: string;
  timestamp: number;
}

const MAX_OUTPUT_ENTRIES = 1500;

interface OutputStore {
  channel: OutputChannel;
  entries: OutputEntry[];
  runningRunId: string | null;
  autoScroll: boolean;
  setChannel(channel: OutputChannel): void;
  setAutoScroll(autoScroll: boolean): void;
  appendEntry(stream: OutputEntry['stream'], text: string): void;
  clear(): void;
  stopRun(): Promise<void>;
  runCommand(command: string, cwd: string, label?: string): Promise<void>;
}

let entryCounter = 1;
let chunkListenerActive = false;

function ensureChunkListener(): void {
  if (chunkListenerActive) return;
  chunkListenerActive = true;
  him.exec.onChunk((event) => {
    const state = useOutputStore.getState();
    if (!state.runningRunId || event.runId !== state.runningRunId) return;
    state.appendEntry(event.stream, event.chunk);
  });
}

export const useOutputStore = create<OutputStore>()((set, get) => ({
  channel: 'runner',
  entries: [],
  runningRunId: null,
  autoScroll: true,

  setChannel: (channel) => set({ channel }),
  setAutoScroll: (autoScroll) => set({ autoScroll }),

  appendEntry: (stream, text) => {
    if (!text) return;
    set((state) => {
      const last = state.entries[state.entries.length - 1];
      // Coalesce consecutive chunks of the same stream when neither is an info banner.
      if (last && last.stream === stream && stream !== 'info' && last.text.length < 4096) {
        const updated = [...state.entries];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text}${text}`,
          timestamp: Date.now(),
        };
        return { entries: updated };
      }
      const next: OutputEntry = {
        id: `out-${entryCounter++}`,
        stream,
        text,
        timestamp: Date.now(),
      };
      const entries = [...state.entries, next];
      return {
        entries:
          entries.length > MAX_OUTPUT_ENTRIES
            ? entries.slice(entries.length - MAX_OUTPUT_ENTRIES)
            : entries,
      };
    });
  },

  clear: () => set({ entries: [] }),

  stopRun: async () => {
    const runId = get().runningRunId;
    if (!runId) return;
    try {
      await him.exec.kill(runId);
    } catch {
      // ignore if already exited
    }
  },

  runCommand: async (command, cwd, label) => {
    ensureChunkListener();
    const previousRunId = get().runningRunId;
    if (previousRunId) {
      try {
        await him.exec.kill(previousRunId);
      } catch {
        // ignore
      }
    }

    const runId = `output-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    useEditorStore.getState().setBottomTab('output');
    set({ channel: 'runner', runningRunId: runId });
    get().appendEntry('info', `[Running] ${label || command}\n`);

    const startedAt = Date.now();
    try {
      const result = await him.exec.run({ runId, command, cwd });
      const elapsed = Date.now() - startedAt;
      if (get().runningRunId === runId) {
        set({ runningRunId: null });
      }
      const combined = `${result.stdout}\n${result.stderr}`;
      const editorState = useEditorStore.getState();
      const activeTab = activeTabFrom(editorState);
      const parsed = parseCompilerDiagnostics(combined, {
        fallbackPath: activeTab?.path,
        workspace: cwd,
      });
      if (parsed.length > 0) {
        const byPath = new Map<string, typeof parsed>();
        for (const p of parsed) {
          const list = byPath.get(p.path) || [];
          list.push(p);
          byPath.set(p.path, list);
        }
        for (const [diagPath, list] of byPath) {
          editorState.setCompilerProblems(diagPath, list);
        }
      } else if (activeTab && result.code === 0) {
        editorState.setCompilerProblems(activeTab.path, []);
      }
      if (result.killed) {
        get().appendEntry('info', `\n[Stopped] terminated after ${elapsed}ms\n`);
      } else {
        get().appendEntry(
          result.code === 0 ? 'info' : 'stderr',
          `\n[Done] exited with code ${result.code ?? 'null'} in ${elapsed}ms\n`,
        );
      }
    } catch (error) {
      if (get().runningRunId === runId) {
        set({ runningRunId: null });
      }
      get().appendEntry('stderr', `\n[Error] ${cleanErrorMessage(error)}\n`);
    }
  },
}));
