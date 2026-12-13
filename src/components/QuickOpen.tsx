import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, FileText, Search, TerminalSquare } from 'lucide-react';
import { FileTypeIcon } from './FileIcon';
import { Kbd } from './ui';
import { cn } from '../lib/utils';
import { useCoreStore } from '../store/core';
import { useEditorStore } from '../store/editor';
import { useConfigStore } from '../store/config';
import { useSessionStore } from '../store/sessions';
import { compactAgent } from '../lib/agent/runtime';
import { createAgent, openWorkspace, switchMode, toggleMode } from '../lib/actions';
import { THEMES } from '../lib/themes';

interface PaletteCommand {
  id: string;
  label: string;
  detail?: string;
  shortcut?: string;
  run(): void;
}

function fuzzyScore(candidate: string, query: string): number {
  if (!query) return 1;
  const lower = candidate.toLowerCase();
  const needle = query.toLowerCase();
  const direct = lower.indexOf(needle);
  if (direct === 0) return 1000 - candidate.length;
  if (direct > 0) return 600 - direct - candidate.length / 10;
  let index = 0;
  let score = 0;
  for (const char of needle) {
    const found = lower.indexOf(char, index);
    if (found === -1) return 0;
    score += found === index ? 4 : 1;
    index = found + 1;
  }
  return score;
}

export function QuickOpen() {
  const open = useCoreStore((state) => state.quickOpen);
  const initialPrefix = useCoreStore((state) => state.quickOpenPrefix);
  const setQuickOpen = useCoreStore((state) => state.setQuickOpen);
  const workspace = useCoreStore((state) => state.workspace);
  const files = useCoreStore((state) => state.workspaceFiles);
  const disableAgentMode = useConfigStore(
    (state) => state.config?.prefs.disableAgentMode === true,
  );
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(initialPrefix || '');
    setIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, initialPrefix]);

  const isCommandMode = query.trimStart().startsWith('>');

  const commands = useMemo<PaletteCommand[]>(() => {
    const list: PaletteCommand[] = [
      ...(disableAgentMode
        ? []
        : [
            {
              id: 'mode:toggle',
              label: 'View: Toggle Agent / IDE Mode',
              shortcut: 'Ctrl+Shift+M',
              run: () => toggleMode(),
            },
            {
              id: 'agent:new',
              label: 'Agent: New Session',
              run: () => {
                switchMode('agent');
                void createAgent();
              },
            },
            {
              id: 'agent:compact',
              label: 'Agent: Compress Active Session',
              run: () => {
                const id = useSessionStore.getState().activeId;
                if (id) compactAgent(id);
              },
            },
          ]),
      {
        id: 'workspace:open',
        label: 'File: Open Workspace Folder…',
        run: () => void openWorkspace(),
      },
      {
        id: 'file:save',
        label: 'File: Save Active File',
        shortcut: 'Ctrl+S',
        run: () => void useEditorStore.getState().save(),
      },
      {
        id: 'settings:open',
        label: 'Preferences: Open Settings',
        shortcut: 'Ctrl+,',
        run: () => useCoreStore.getState().setSettingsOpen(true),
      },
      {
        id: 'view:terminal',
        label: 'View: Toggle Bottom Panel / Terminal',
        shortcut: 'Ctrl+J',
        run: () => {
          switchMode('ide');
          const ed = useEditorStore.getState();
          ed.setBottomTab('terminal');
          ed.setBottomOpen(!ed.bottomOpen);
        },
      },
      {
        id: 'view:output',
        label: 'View: Show Output Window',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setBottomTab('output');
        },
      },
      {
        id: 'view:explorer',
        label: 'View: Show Explorer',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setSidebarView('explorer');
        },
      },
      {
        id: 'view:search',
        label: 'View: Show Workspace Search',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setSidebarView('search');
        },
      },
      {
        id: 'view:git',
        label: 'View: Show Source Control (Git)',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setSidebarView('git');
        },
      },
      {
        id: 'view:debug',
        label: 'View: Show Debugger',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setSidebarView('debug');
        },
      },
      {
        id: 'workspace:refresh',
        label: 'Workspace: Refresh Files & Git Status',
        run: () => {
          void useCoreStore.getState().refreshWorkspaceFiles();
          void useCoreStore.getState().refreshGit();
        },
      },
    ];
    for (const theme of THEMES) {
      list.push({
        id: `theme:${theme.id}`,
        label: `Theme: ${theme.name}`,
        run: () => useConfigStore.getState().setPrefs({ theme: theme.id }),
      });
    }
    return list;
  }, [disableAgentMode]);

  const fileResults = useMemo(() => {
    if (isCommandMode) return [];
    const trimmed = query.trim();
    const scored = files
      .map((file) => ({ file, score: fuzzyScore(file, trimmed) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.file.length - b.file.length)
      .slice(0, 14);
    return scored.map((item) => item.file);
  }, [files, query, isCommandMode]);

  const commandResults = useMemo(() => {
    if (!isCommandMode) return [];
    const needle = query.trimStart().slice(1).trim();
    return commands
      .map((cmd) => ({ cmd, score: fuzzyScore(cmd.label, needle) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 16)
      .map((item) => item.cmd);
  }, [commands, query, isCommandMode]);

  const resultCount = isCommandMode ? commandResults.length : fileResults.length;

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const active = listRef.current.querySelector<HTMLElement>(`[data-index="${index}"]`);
    active?.scrollIntoView({ block: 'nearest' });
  }, [index, open]);

  if (!open) return null;

  const chooseFile = (relative: string) => {
    if (!workspace) return;
    setQuickOpen(false);
    switchMode('ide');
    const absolute = `${workspace.replace(/[\\/]+$/, '')}/${relative}`;
    void useEditorStore.getState().openFile(absolute);
  };

  const runCommand = (cmd: PaletteCommand) => {
    setQuickOpen(false);
    cmd.run();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center scrim pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setQuickOpen(false);
      }}
    >
      <div className="w-[min(620px,92vw)] overflow-hidden rounded-lg border border-line-strong bg-ink-800 shadow-panel">
        <div className="flex h-10 items-center gap-2 border-b border-line px-3">
          {isCommandMode ? (
            <TerminalSquare size={12} className="shrink-0 text-accent" />
          ) : (
            <Search size={12} className="shrink-0 text-mist-ghost" />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setIndex((value) => (resultCount ? (value + 1) % resultCount : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setIndex((value) =>
                  resultCount ? (value - 1 + resultCount) % resultCount : 0,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (isCommandMode && commandResults[index]) runCommand(commandResults[index]);
                else if (!isCommandMode && fileResults[index]) chooseFile(fileResults[index]);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setQuickOpen(false);
              }
            }}
            placeholder={
              isCommandMode
                ? 'Type a command…'
                : workspace
                  ? 'Search files by name… (type > for commands)'
                  : 'Open a workspace to search files (or type > for commands)'
            }
            spellCheck={false}
            className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-[12px] text-mist-bright outline-none placeholder:text-mist-ghost"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div ref={listRef} className="thin-scrollbar max-h-[46vh] overflow-y-auto p-1.5">
          {resultCount === 0 && (
            <div className="px-3 py-4 text-center text-[10px] text-mist-ghost">
              {isCommandMode
                ? 'No matching commands.'
                : files.length === 0
                  ? 'No files indexed for this workspace.'
                  : 'No matching files.'}
            </div>
          )}
          {isCommandMode
            ? commandResults.map((cmd, position) => {
                const active = position === index;
                return (
                  <button
                    key={cmd.id}
                    data-index={position}
                    onMouseEnter={() => setIndex(position)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => runCommand(cmd)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left',
                      active ? 'bg-ink-750' : 'hover:bg-ink-750/60',
                    )}
                  >
                    <TerminalSquare size={11} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[10.5px] text-mist-bright">
                        {cmd.label}
                      </span>
                      {cmd.detail && (
                        <span className="block truncate font-mono text-[8.5px] text-mist-ghost">
                          {cmd.detail}
                        </span>
                      )}
                    </span>
                    {cmd.shortcut && <Kbd>{cmd.shortcut}</Kbd>}
                  </button>
                );
              })
            : fileResults.map((file, position) => {
                const parts = file.split('/');
                const name = parts.pop() || file;
                const active = position === index;
                return (
                  <button
                    key={file}
                    data-index={position}
                    onMouseEnter={() => setIndex(position)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseFile(file)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left',
                      active ? 'bg-ink-750' : 'hover:bg-ink-750/60',
                    )}
                  >
                    <FileTypeIcon name={file} size={11} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[10.5px] text-mist-bright">
                        {name}
                      </span>
                      <span className="block truncate font-mono text-[8.5px] text-mist-ghost">
                        {parts.join('/') || './'}
                      </span>
                    </span>
                    {active && <CornerDownLeft size={10} className="shrink-0 text-mist-ghost" />}
                  </button>
                );
              })}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 font-mono text-[8px] text-mist-ghost">
          <span>↑↓ navigate</span>
          <span>Enter {isCommandMode ? 'run' : 'open'}</span>
          <span>{isCommandMode ? 'Ctrl+P files' : '> commands'}</span>
          <span className="ml-auto flex items-center gap-1">
            <FileText size={8} /> {isCommandMode ? `${commands.length} commands` : `${files.length} files`}
          </span>
        </div>
      </div>
    </div>
  );
}
