import { useEffect, useRef } from 'react';
import { Copy, Play, Square, Terminal, Trash2 } from 'lucide-react';
import { him } from '../../lib/bridge';
import { cn, relativeTo } from '../../lib/utils';
import { isRunnableTab } from '../../lib/runCommand';
import { resolveTabRunCommand } from '../../lib/runTab';
import { useCoreStore } from '../../store/core';
import { activeTabFrom, useEditorStore } from '../../store/editor';
import { useDebugStore } from '../../store/debug';
import { useOutputStore, type OutputChannel } from '../../store/output';
import { toast } from '../../store/toast';
import { Button, IconButton } from '../ui';

const CHANNELS: Array<{ id: OutputChannel; label: string }> = [
  { id: 'runner', label: 'Code Runner' },
  { id: 'debug', label: 'Debug Console' },
];

export function OutputPane() {
  const channel = useOutputStore((state) => state.channel);
  const entries = useOutputStore((state) => state.entries);
  const runningRunId = useOutputStore((state) => state.runningRunId);
  const autoScroll = useOutputStore((state) => state.autoScroll);
  const setChannel = useOutputStore((state) => state.setChannel);
  const setAutoScroll = useOutputStore((state) => state.setAutoScroll);
  const clear = useOutputStore((state) => state.clear);
  const stopRun = useOutputStore((state) => state.stopRun);
  const runCommand = useOutputStore((state) => state.runCommand);

  const debugConsoleLines = useDebugStore((state) => state.consoleLines);
  const workspace = useCoreStore((state) => state.workspace);
  const activeTab = useEditorStore((state) => activeTabFrom(state));
  const runnable = activeTab ? isRunnableTab(activeTab) : false;

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoScroll || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [entries, debugConsoleLines, channel, autoScroll]);

  const runActiveInOutput = async () => {
    const tab = activeTabFrom(useEditorStore.getState());
    if (!tab || !workspace) return;
    if (tab.dirty) {
      const saved = await useEditorStore.getState().save(tab.path);
      if (!saved) return;
    }
    const command = await resolveTabRunCommand(tab);
    if (!command) return;
    const label = relativeTo(workspace, tab.path);
    void runCommand(command, workspace, label);
  };

  const copyOutput = () => {
    const text =
      channel === 'runner'
        ? entries.map((entry) => entry.text).join('')
        : debugConsoleLines.join('');
    if (!text) return;
    void him.clipboard.writeText(text).catch(() => navigator.clipboard.writeText(text));
    toast('success', 'Output copied to clipboard.');
  };

  const hasContent =
    channel === 'runner' ? entries.length > 0 : debugConsoleLines.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-950">
      <div className="flex h-7 shrink-0 items-center gap-2 border-b border-line/70 bg-ink-900/35 px-2.5">
        <div className="flex items-center gap-1">
          {CHANNELS.map((item) => (
            <button
              key={item.id}
              onClick={() => setChannel(item.id)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[9px] transition-colors',
                channel === item.id
                  ? 'bg-ink-800 text-mist-bright'
                  : 'text-mist-faint hover:bg-ink-850 hover:text-mist',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        {runningRunId && (
          <span className="flex items-center gap-1 font-mono text-[8.5px] text-mint">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-mint" />
            Running
          </span>
        )}
        <div className="flex-1" />
        <div className="flex items-center gap-1">
          {channel === 'runner' && runningRunId ? (
            <button
              onClick={() => void stopRun()}
              className="flex h-5 items-center gap-1 rounded border border-coral/30 bg-coral/10 px-1.5 text-[8.5px] text-coral-soft transition-colors hover:bg-coral/20"
              title="Stop running process"
            >
              <Square size={8} fill="currentColor" />
              Stop
            </button>
          ) : (
            channel === 'runner' &&
            runnable &&
            workspace && (
              <button
                onClick={() => void runActiveInOutput()}
                className="flex h-5 items-center gap-1 rounded border border-mint/25 bg-mint/[0.04] px-1.5 text-[8.5px] text-mint transition-colors hover:bg-mint/10"
                title="Run active file in Output"
              >
                <Play size={8} fill="currentColor" />
                Run
              </button>
            )
          )}
          <button
            onClick={() => setAutoScroll(!autoScroll)}
            className={cn(
              'h-5 rounded px-1.5 text-[8.5px] transition-colors',
              autoScroll
                ? 'bg-ink-800 text-mist'
                : 'text-mist-faint hover:bg-ink-850 hover:text-mist',
            )}
            title="Toggle auto-scroll"
          >
            Auto-scroll
          </button>
          <IconButton label="Copy output" size="xs" disabled={!hasContent} onClick={copyOutput}>
            <Copy size={10} />
          </IconButton>
          {channel === 'runner' && (
            <IconButton label="Clear output" size="xs" disabled={!hasContent} onClick={clear}>
              <Trash2 size={10} />
            </IconButton>
          )}
        </div>
      </div>

      <div ref={scrollRef} className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {!hasContent ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-900/70">
              <Terminal size={14} className="text-mist-faint" />
            </div>
            <div className="text-[11px] font-medium text-mist">
              {channel === 'runner' ? 'No output yet' : 'No debug console output'}
            </div>
            <p className="mt-1 max-w-[340px] text-[9.5px] leading-relaxed text-mist-faint">
              {channel === 'runner'
                ? 'Use "Run in Output" from the Run menu (or click Run below) to view non-interactive stdout and stderr cleanly here. Interactive stdin programs run in Terminal.'
                : 'Debugger logs and stdout/stderr from active debug sessions appear here.'}
            </p>
            {channel === 'runner' && runnable && workspace && (
              <Button
                size="xs"
                variant="outline"
                className="mt-3"
                icon={<Play size={9} fill="currentColor" />}
                onClick={() => void runActiveInOutput()}
              >
                Run active file in Output
              </Button>
            )}
          </div>
        ) : channel === 'runner' ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.45]">
            {entries.map((entry) => (
              <span
                key={entry.id}
                className={cn(
                  entry.stream === 'stderr'
                    ? 'text-coral-soft'
                    : entry.stream === 'info'
                      ? 'text-mist-faint'
                      : 'text-mist',
                )}
              >
                {entry.text}
              </span>
            ))}
          </pre>
        ) : (
          <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.45] text-mist">
            {debugConsoleLines.join('')}
          </pre>
        )}
      </div>
    </div>
  );
}
