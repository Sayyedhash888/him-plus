import { fuzzyScore, parseLocation, createFileSearch } from '../lib/quickOpen';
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
import { createAgent, newProjectFile, openWorkspace, switchMode, toggleMode } from '../lib/actions';
import { THEMES } from '../lib/themes';

interface PaletteCommand {
  id: string;
  label: string;
  detail?: string;
  shortcut?: string;
  run(): void;
}

export function QuickOpen() {
  const open = useCoreStore((state) => state.quickOpen);
  const initialPrefix = useCoreStore((state) => state.quickOpenPrefix);
  const setQuickOpen = useCoreStore((state) => state.setQuickOpen);
  const workspace = useCoreStore((state) => state.workspace);
  const files = useCoreStore((state) => state.workspaceFiles);
  const hasCustomTheme = useConfigStore(state => !!state.config?.prefs.customTheme);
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
        id: 'file:new',
        label: 'File: New File',
        shortcut: 'Ctrl+N',
        run: () => void newProjectFile(),
      },
      {
        id: 'help:start',
        label: 'Help: Getting Started and Shortcuts',
        shortcut: 'F1',
        run: () => useCoreStore.getState().setHelpOpen(true),
      },
      {
        id: 'file:save',
        label: 'File: Save Active File',
        shortcut: 'Ctrl+S',
        run: () => void useEditorStore.getState().save(),
      },
      {
        id: 'file:save-all',
        label: 'File: Save All',
        shortcut: 'Ctrl+Shift+S',
        run: () => void useEditorStore.getState().saveAll(),
      },
      {
        id: 'file:reopen',
        label: 'File: Reopen Closed Tab',
        shortcut: 'Ctrl+Shift+T',
        run: () => { switchMode('ide'); void useEditorStore.getState().reopenClosed(); },
      },
      {
        id: 'file:close',
        label: 'File: Close Active Tab',
        shortcut: 'Ctrl+W',
        run: () => { switchMode('ide'); window.dispatchEvent(new Event('him:close-tab')); },
      },
      ...([1, -1] as const).map(direction => ({
        id: direction === 1 ? 'file:next' : 'file:previous',
        label: direction === 1 ? 'File: Next Tab' : 'File: Previous Tab',
        shortcut: direction === 1 ? 'Ctrl+Tab' : 'Ctrl+Shift+Tab',
        run: () => { switchMode('ide'); useEditorStore.getState().cycleTab(direction); },
      })),
      {
        id: 'view:problems',
        label: 'View: Show Problems and Errors',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setBottomTab('problems');
        },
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
        run: () => {
          switchMode('ide');
          const ed = useEditorStore.getState();
          if (ed.bottomOpen && ed.bottomTab === 'terminal') ed.setBottomOpen(false);
          else ed.setBottomTab('terminal');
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
        id: 'view:extensions',
        label: 'Extensions: Manage Snippet Packs',
        shortcut: 'Ctrl+Shift+X',
        run: () => {
          switchMode('ide');
          useEditorStore.getState().setSidebarView('extensions');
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
    if (hasCustomTheme) list.push({
      id: 'theme:custom',
      label: 'Theme: Custom',
      run: () => useConfigStore.getState().setPrefs({ theme: 'custom' }),
    });
    for (const theme of THEMES) {
      list.push({
        id: `theme:${theme.id}`,
        label: `Theme: ${theme.name}`,
        run: () => useConfigStore.getState().setPrefs({ theme: theme.id }),
      });
    }
    return list;
  }, [disableAgentMode, hasCustomTheme]);

  const location = parseLocation(query);
  const searchFiles = useMemo(() => createFileSearch(files), [files]);
  const matches = useMemo(
    () => open && workspace && !isCommandMode ? searchFiles(location.text) : [],
    [searchFiles, location.text, open, workspace, isCommandMode],
  );
  const [limit, setLimit] = useState(50);
  const fileResults = matches.slice(0, limit);

  const commandResults = useMemo(() => {
    if (!isCommandMode) return [];
    const needle = query.trimStart().slice(1).trim();
    return commands
      .map((cmd) => ({ cmd, score: fuzzyScore(cmd.label, needle) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.cmd);
  }, [commands, query, isCommandMode]);

  const resultCount = isCommandMode ? commandResults.length : fileResults.length;

  useEffect(() => {
    setIndex(0);
    setLimit(50);
  }, [query, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const active = listRef.current.querySelector<HTMLElement>(`[data-index="${index}"]`);
    active?.scrollIntoView({ block: 'nearest' });
  }, [index, open]);

  if (!open) return null;

  const chooseFile = (relative: string, side = false) => {
    if (!workspace) return;
    setQuickOpen(false);
    switchMode('ide');
    const absolute = `${workspace.replace(/[\\/]+$/, '')}/${relative}`;
    void useEditorStore.getState().openFile(absolute, { line: location.line, column: location.column, side });
  };

  const runCommand = (cmd: PaletteCommand) => {
    setQuickOpen(false);
    cmd.run();
  };

  return (
    <div
      onKeyDown={event => {
        if (event.key === 'Escape') setQuickOpen(false);
      }}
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
            aria-label={isCommandMode ? 'Search commands' : 'Search files'}
            role="combobox"
            aria-expanded="true"
            aria-controls="quick-results"
            aria-activedescendant={index < resultCount ? 'quick-option-' + index : undefined}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                if (!isCommandMode && index === resultCount - 1 && matches.length > limit) {
                  setLimit(limit + 50);
                  setIndex(index + 1);
                  return;
                }
                setIndex((value) => (resultCount ? (value + 1) % resultCount : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setIndex((value) =>
                  resultCount ? (value - 1 + resultCount) % resultCount : 0,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (isCommandMode && commandResults[index]) runCommand(commandResults[index]);
                else if (!isCommandMode && fileResults[index]) chooseFile(fileResults[index], event.ctrlKey || event.metaKey);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setQuickOpen(false);
              }
            }}
            placeholder={
              isCommandMode
                ? 'Type a command…'
                : workspace
                  ? 'Find a file or jump to file:line:column'
                  : 'Open a folder to search its files'
            }
            spellCheck={false}
            className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-[12px] text-mist-bright outline-none placeholder:text-mist-ghost"
          />
          <button
            type="button"
            className="rounded border border-line px-2 py-1 text-[11px] text-mist hover:bg-ink-750 hover:text-mist-bright"
            onClick={() => {
              setQuery(isCommandMode ? query.trimStart().slice(1).trimStart() : '>' + query);
              inputRef.current?.focus();
            }}
          >
            {isCommandMode ? 'Search files' : 'Search commands'}
          </button>
          <Kbd>Esc</Kbd>
        </div>
        {!isCommandMode && !workspace && (
          <button className="m-3 rounded px-2 py-1 text-xs text-accent hover:bg-ink-750"
            onClick={() => { setQuickOpen(false); void openWorkspace(); }}>
            Open workspace folder…
          </button>
        )}
        <div id="quick-results" role="listbox" aria-label={isCommandMode ? 'Commands' : 'Files'}
          onScroll={event => {
            const list = event.currentTarget;
            if (!isCommandMode && limit < matches.length && list.scrollHeight - list.scrollTop - list.clientHeight < 80)
              setLimit(limit + 50);
          }}
          ref={listRef} className="thin-scrollbar max-h-[46vh] overflow-y-auto p-1.5">
          {resultCount === 0 && (isCommandMode || workspace) && (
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
                    role="option"
                    aria-selected={active}
                    id={'quick-option-' + position}
                    tabIndex={-1}
                    data-index={position}
                    onMouseMove={() => setIndex(position)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => runCommand(cmd)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left',
                      active ? 'bg-ink-750 ring-1 ring-inset ring-accent/40' : 'hover:bg-ink-750/60',
                    )}
                  >
                    <TerminalSquare size={11} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[12px] text-mist-bright">
                        {cmd.label}
                      </span>
                      {cmd.detail && (
                        <span className="block truncate font-mono text-[10px] text-mist-faint">
                          {cmd.detail}
                        </span>
                      )}
                    </span>
                    {cmd.shortcut && <Kbd>{cmd.shortcut}</Kbd>}
                  </button>
                );
              })
            : fileResults.map((file, position) => {
                const parts = file.replaceAll('\\', '/').split('/');
                const name = parts.pop() || file;
                const active = position === index;
                return (
                  <button
                    key={file}
                    role="option"
                    aria-selected={active}
                    id={'quick-option-' + position}
                    tabIndex={-1}
                    data-index={position}
                    onMouseMove={() => setIndex(position)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => chooseFile(file, event.ctrlKey || event.metaKey)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left',
                      active ? 'bg-ink-750 ring-1 ring-inset ring-accent/40' : 'hover:bg-ink-750/60',
                    )}
                  >
                    <FileTypeIcon name={file} size={11} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[12px] text-mist-bright">
                        {name}
                      </span>
                      <span className="block truncate font-mono text-[10px] text-mist-faint">
                        {parts.join('/') || './'}
                      </span>
                    </span>
                    {active && <CornerDownLeft size={10} className="shrink-0 text-mist-ghost" />}
                  </button>
                );
              })}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 font-mono text-[10px] text-mist-faint">
          <span>↑↓ navigate</span>
          <span>Enter {isCommandMode ? 'run' : 'open'}</span>
          {!isCommandMode && <span>Ctrl+Enter open beside</span>}
          {location.line && !isCommandMode && <span className="text-accent">Ln {location.line}, Col {location.column}</span>}
          <span className="ml-auto flex items-center gap-1">
            <FileText size={8} /> {isCommandMode ? `${commandResults.length} commands` : `${matches.length} files`}
          </span>
        </div>
      </div>
    </div>
  );
}
