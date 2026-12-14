import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, Trash2 } from 'lucide-react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import type { ITheme } from '@xterm/xterm';
import type { TerminalTabInfo } from '../../types';
import { him, cleanErrorMessage } from '../../lib/bridge';
import { parseCompilerDiagnostics } from '../../lib/compilerDiagnostics';
import { cn } from '../../lib/utils';
import { activeTabFrom, useEditorStore, type TerminalCommandRequest } from '../../store/editor';
import { toast } from '../../store/toast';
import { useAppTheme } from '../../lib/useTheme';
import { xtermTheme } from '../../lib/themes';

export interface TerminalFailure {
  command: string;
  code: number | null;
  output: string;
  cwd: string;
}

const MAX_REMEMBERED_OUTPUT = 40_000;

/**
 * Real terminal: xterm.js is wired directly to a PTY (ConPTY on Windows), so
 * full-screen TUIs, colors, REPLs and interactive prompts work. Input, resize
 * and kill flow through the pty: IPC bridge.
 */
export function TerminalPane({
  terminal,
  isVisible,
  commandRequest,
  onCommandConsumed,
}: {
  terminal: TerminalTabInfo;
  isVisible: boolean;
  onFailure?(failure: TerminalFailure): void;
  commandRequest: Pick<TerminalCommandRequest, 'id' | 'command'> | null;
  onCommandConsumed(id: number): void;
}) {
  const appTheme = useAppTheme();
  const themeRef = useRef<ITheme>(xtermTheme(appTheme) as ITheme);
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const ptyIdRef = useRef<string | null>(null);
  const bootPromiseRef = useRef<Promise<string | null> | null>(null);
  const recentOutputRef = useRef('');
  const activeRunOutputRef = useRef('');
  const activeRunStreamingRef = useRef(false);
  const diagTimerRef = useRef<number | null>(null);
  const runCommandRef = useRef<((command: string) => Promise<boolean>) | null>(null);
  const consumedRef = useRef(onCommandConsumed);
  consumedRef.current = onCommandConsumed;
  const setLastTerminal = useEditorStore((state) => state.setLastTerminal);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    selectionText: string;
  } | null>(null);

  const writeClipboardText = async (text: string) => {
    try {
      await him.clipboard.writeText(text);
      return true;
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    }
  };

  const readClipboardText = async (): Promise<string> => {
    try {
      return await him.clipboard.readText();
    } catch {
      return navigator.clipboard.readText();
    }
  };

  const focusTerminal = () => {
    try {
      fitRef.current?.fit();
    } catch {
      // ignore transient layout errors
    }
    termRef.current?.focus();
  };

  useEffect(() => {
    const next = xtermTheme(appTheme) as ITheme;
    themeRef.current = next;
    if (termRef.current) termRef.current.options.theme = next;
  }, [appTheme.id]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    const term = new XTerm({
      fontFamily:
        '"JetBrains Mono Variable", "JetBrains Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 11.25,
      lineHeight: 1.35,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 8000,
      theme: themeRef.current,
      allowTransparency: false,
      convertEol: false,
      macOptionIsMeta: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && !event.altKey && key === 'c' && (event.shiftKey || term.hasSelection())) {
        const selected = term.getSelection();
        if (selected) {
          void writeClipboardText(selected).then((ok) => {
            if (ok) {
              term.clearSelection();
              toast('success', 'Terminal selection copied.');
            } else {
              toast('error', 'Clipboard write failed.');
            }
          });
        }
        return false;
      }
      if ((mod && !event.altKey && key === 'v') || (event.shiftKey && event.key === 'Insert')) {
        void readClipboardText()
          .then((text) => {
            if (!text) return;
            term.paste(text);
          })
          .catch(() => {
            toast('error', 'Clipboard read failed.');
          });
        return false;
      }
      return true;
    });
    term.open(container);
    termRef.current = term;
    fitRef.current = fit;
    try {
      fit.fit();
    } catch {
      // hidden or sizing before first paint
    }
    term.focus();

    const dataDisposable = term.onData((data) => {
      const id = ptyIdRef.current;
      if (id) void him.pty.input(id, data).catch(() => undefined);
    });
    const resizeDisposable = term.onResize(({ cols, rows }) => {
      const id = ptyIdRef.current;
      if (id) void him.pty.resize(id, cols, rows).catch(() => undefined);
    });
    const unsubscribe = him.pty.onData((event) => {
      if (!ptyIdRef.current || event.id !== ptyIdRef.current) return;
      recentOutputRef.current = `${recentOutputRef.current}${event.chunk}`.slice(
        -MAX_REMEMBERED_OUTPUT,
      );
      if (activeRunStreamingRef.current) {
        activeRunOutputRef.current = `${activeRunOutputRef.current}${event.chunk}`.slice(
          -MAX_REMEMBERED_OUTPUT,
        );
        if (diagTimerRef.current) window.clearTimeout(diagTimerRef.current);
        diagTimerRef.current = window.setTimeout(() => {
          diagTimerRef.current = null;
          const editorState = useEditorStore.getState();
          const activeTab = activeTabFrom(editorState);
          const parsed = parseCompilerDiagnostics(activeRunOutputRef.current, {
            fallbackPath: activeTab?.path,
            workspace: terminal.cwd,
          });
          if (parsed.length > 0) {
            const byPath = new Map<string, typeof parsed>();
            for (const problem of parsed) {
              const list = byPath.get(problem.path) || [];
              list.push(problem);
              byPath.set(problem.path, list);
            }
            for (const [diagPath, list] of byPath) {
              editorState.setCompilerProblems(diagPath, list);
            }
          }
        }, 160);
      }
      term.write(event.chunk);
    });

    const boot = async (): Promise<string | null> => {
      try {
        const created = await him.pty.create(
          terminal.cwd,
          term.cols || 120,
          term.rows || 30,
        );
        if (disposed) {
          void him.pty.dispose(created.id).catch(() => undefined);
          return null;
        }
        ptyIdRef.current = created.id;
        void him.pty.resize(created.id, term.cols, term.rows).catch(() => undefined);
        term.focus();
        return created.id;
      } catch (error) {
        const message = cleanErrorMessage(error);
        term.writeln(`\x1b[38;2;242;112;112mHIM+ could not start a terminal: ${message}\x1b[0m`);
        toast('error', message, 'Terminal failed');
        return null;
      }
    };
    bootPromiseRef.current = boot();

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        try {
          fit.fit();
        } catch {
          // ignore transient layout errors
        }
      });
    });
    observer.observe(container);

    runCommandRef.current = async (command: string) => {
      focusTerminal();
      activeRunOutputRef.current = '';
      activeRunStreamingRef.current = true;
      const activeTab = activeTabFrom(useEditorStore.getState());
      if (activeTab) useEditorStore.getState().setCompilerProblems(activeTab.path, []);
      const id = ptyIdRef.current || (await bootPromiseRef.current);
      if (disposed || !id) return false;
      const result = await him.pty.runCommand(id, command);
      if (disposed || !result.ok) return false;
      setLastTerminal({
        command,
        cwd: terminal.cwd,
        output: recentOutputRef.current.slice(-MAX_REMEMBERED_OUTPUT),
        code: null,
      });
      requestAnimationFrame(() => focusTerminal());
      window.setTimeout(() => focusTerminal(), 60);
      return true;
    };

    return () => {
      disposed = true;
      runCommandRef.current = null;
      bootPromiseRef.current = null;
      const id = ptyIdRef.current;
      ptyIdRef.current = null;
      if (diagTimerRef.current) {
        window.clearTimeout(diagTimerRef.current);
        diagTimerRef.current = null;
      }
      dataDisposable.dispose();
      resizeDisposable.dispose();
      unsubscribe();
      observer.disconnect();
      if (id) void him.pty.dispose(id).catch(() => undefined);
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [terminal.id]);

  useEffect(() => {
    if (!commandRequest || !isVisible) return;
    const { id, command } = commandRequest;
    focusTerminal();
    const timer = window.setTimeout(() => {
      consumedRef.current(id);
      focusTerminal();
      void (async () => {
        const runner = runCommandRef.current;
        if (!runner) return;
        try {
          const ran = await runner(command);
          if (!ran) {
            toast('info', 'Terminal is still starting up. Try again in a moment.', 'Terminal');
          }
        } catch (error) {
          toast('error', cleanErrorMessage(error), 'Could not run command');
        }
      })();
    }, 25);
    return () => window.clearTimeout(timer);
  }, [commandRequest?.id, isVisible]);

  useEffect(() => {
    if (!isVisible) return;
    const timer = window.setTimeout(() => {
      try {
        fitRef.current?.fit();
      } catch {
        // ignore
      }
      termRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isVisible, terminal.id]);

  const copySelection = async (explicitSelection?: string) => {
    const selected = explicitSelection ?? termRef.current?.getSelection() ?? '';
    setContextMenu(null);
    if (!selected) return;
    const ok = await writeClipboardText(selected);
    if (ok) {
      termRef.current?.clearSelection();
      toast('success', 'Terminal selection copied.');
    } else {
      toast('error', 'Clipboard write failed.');
    }
    focusTerminal();
  };

  const pasteClipboard = async () => {
    setContextMenu(null);
    try {
      const text = await readClipboardText();
      if (text) {
        if (termRef.current) {
          termRef.current.paste(text);
        } else if (ptyIdRef.current) {
          await him.pty.input(ptyIdRef.current, text);
        }
      }
    } catch {
      toast('error', 'Clipboard read failed.');
    }
    focusTerminal();
  };

  return (
    <div
      className={cn(
        'terminal-shell relative h-full min-h-0 w-full overflow-hidden',
        isVisible ? 'block' : 'hidden',
      )}
      onContextMenu={(event) => {
        event.preventDefault();
        setContextMenu({
          x: Math.min(event.clientX, window.innerWidth - 185),
          y: Math.min(event.clientY, window.innerHeight - 135),
          selectionText: termRef.current?.getSelection() || '',
        });
      }}
    >
      <div ref={containerRef} className="h-full w-full" />
      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-[90]"
            onMouseDown={() => setContextMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            className="fixed z-[95] w-[178px] animate-slide-down overflow-hidden rounded-md border border-line-strong bg-ink-800 p-1 shadow-panel"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button
              type="button"
              disabled={!contextMenu.selectionText}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => void copySelection(contextMenu.selectionText)}
              className={cn(
                'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[10px] transition-colors',
                contextMenu.selectionText
                  ? 'text-mist-dim hover:bg-ink-750 hover:text-mist-bright'
                  : 'cursor-default text-mist-ghost opacity-45',
              )}
            >
              <Copy size={11} className="text-mist-ghost" />
              <span className="flex-1">Copy</span>
              <span className="font-mono text-[8.5px] text-mist-ghost">Ctrl+C</span>
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => void pasteClipboard()}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[10px] text-mist-dim transition-colors hover:bg-ink-750 hover:text-mist-bright"
            >
              <ClipboardPaste size={11} className="text-mist-ghost" />
              <span className="flex-1">Paste</span>
              <span className="font-mono text-[8.5px] text-mist-ghost">Ctrl+V</span>
            </button>
            <div className="my-1 h-px bg-line" />
            <button
              type="button"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => {
                setContextMenu(null);
                termRef.current?.clear();
                focusTerminal();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[10px] text-mist-dim transition-colors hover:bg-ink-750 hover:text-mist-bright"
            >
              <Trash2 size={11} className="text-mist-ghost" />
              <span>Clear terminal</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
