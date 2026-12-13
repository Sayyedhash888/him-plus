import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Repeat, Volume2 } from 'lucide-react';
import { him } from '../../lib/bridge';
import { cn } from '../../lib/utils';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** Built-in audio previewer for game SFX and music assets (.wav, .ogg, .mp3, .flac). */
export function AudioViewer({
  audioUrl,
  audioBytes,
  name,
  path,
}: {
  audioUrl?: string;
  audioBytes?: number;
  name: string;
  path: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState(1);
  const [duration, setDuration] = useState<number | null>(null);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, audioUrl]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-950">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-line bg-ink-900/60 px-2.5">
        <Volume2 size={11} className="shrink-0 text-mint" />
        <span className="shrink-0 text-[9px] uppercase tracking-[0.1em] text-mist-ghost">
          Audio
        </span>
        <span className="min-w-0 truncate font-mono text-[9.5px] text-mist-dim">{name}</span>
        {audioBytes && (
          <span className="shrink-0 font-mono text-[8.5px] text-mist-ghost">
            {formatBytes(audioBytes)}
          </span>
        )}
        {duration !== null && Number.isFinite(duration) && (
          <span className="shrink-0 font-mono text-[8.5px] text-mist-ghost">
            · {duration.toFixed(2)}s
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={() => setLoop((v) => !v)}
            className={cn(
              'flex h-5 items-center gap-1 rounded border px-1.5 text-[8.5px]',
              loop
                ? 'border-accent/25 bg-accent/[0.06] text-accent-soft'
                : 'border-line text-mist-faint hover:text-mist',
            )}
            title="Loop audio"
          >
            <Repeat size={9} />
            Loop
          </button>
          {[0.5, 1, 1.5, 2].map((speed) => (
            <button
              key={speed}
              onClick={() => setRate(speed)}
              className={cn(
                'flex h-5 items-center rounded border px-1.5 font-mono text-[8.5px]',
                rate === speed
                  ? 'border-accent/25 bg-accent/[0.06] text-accent-soft'
                  : 'border-line text-mist-faint hover:text-mist',
              )}
            >
              {speed}x
            </button>
          ))}
          <button
            onClick={() => him.app.showItemInFolder(path)}
            className="ml-1 flex h-5 w-5 items-center justify-center rounded text-mist-faint hover:bg-ink-750 hover:text-mist"
            title="Reveal in file explorer"
          >
            <FolderOpen size={10} />
          </button>
        </div>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center p-6">
        <div className="w-full max-w-[460px] rounded-xl border border-line bg-ink-900/70 p-6 text-center shadow-panel">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-mint/20 bg-mint/[0.06]">
            <Volume2 size={20} className="text-mint" />
          </div>
          <div className="truncate font-mono text-[12px] font-medium text-mist-bright">{name}</div>
          <div className="mt-1 text-[9.5px] text-mist-faint">
            {[formatBytes(audioBytes), duration !== null ? `${duration.toFixed(2)}s` : null]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {audioUrl && (
            <audio
              ref={audioRef}
              src={audioUrl}
              controls
              loop={loop}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              className="mt-5 w-full"
            />
          )}
        </div>
      </div>
    </div>
  );
}
