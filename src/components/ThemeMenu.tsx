import { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { type ThemeMode, THEMES, applyThemeCss, getTheme } from '../lib/themes';
import { CustomThemeEditor } from './CustomThemeEditor';
import { useConfigStore } from '../store/config';
import { useClickOutside } from '../lib/hooks';
import { cn } from '../lib/utils';

export type ThemeFilter = 'all' | ThemeMode;

export function ThemeFilters({ value, onChange }: { value: ThemeFilter; onChange(value: ThemeFilter): void }) {
  return (
    <div role="group" aria-label="Filter themes" className="flex rounded-md border border-line bg-ink-950/60 p-0.5">
      {(['all', 'light', 'dark'] as const).map(mode => (
        <button key={mode} type="button" aria-pressed={value === mode} data-theme-filter={mode}
          onClick={() => onChange(mode)}
          className={cn('flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium',
            value === mode ? 'bg-ink-750 text-mist-bright shadow-sm' : 'text-mist-dim hover:text-mist-bright')}>
          {mode === 'light' && <Sun size={12} />}
          {mode === 'dark' && <Moon size={12} />}
          {mode === 'all' ? 'All' : mode === 'light' ? 'Light' : 'Dark'}
          <span className="font-mono text-[10px] text-mist-dim">
            {mode === 'all' ? THEMES.length : THEMES.filter(theme => theme.mode === mode).length}
          </span>
        </button>
      ))}
    </div>
  );
}

function ThemeSwatch({ theme }: { theme: ReturnType<typeof getTheme> }) {
  return (
    <span
      className="flex h-4 w-8 shrink-0 items-end overflow-hidden rounded-[3px] border border-line-strong"
      style={{ background: theme.colors.ink900 }}
    >
      <span className="h-1.5 w-1/3" style={{ background: theme.colors.accent }} />
      <span className="h-1.5 w-1/3" style={{ background: theme.colors.mint }} />
      <span className="h-1.5 w-1/3" style={{ background: theme.colors.coral }} />
    </span>
  );
}

export function ThemeMenu() {
  const config = useConfigStore((state) => state.config);
  const setPrefs = useConfigStore((state) => state.setPrefs);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<ThemeFilter>('all');
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open]);
  useClickOutside(ref, () => setOpen(false), open);
  const current = getTheme(config?.prefs.theme, config?.prefs.customTheme);

  const choose = (id: string) => {
    const theme = getTheme(id);
    applyThemeCss(theme);
    setPrefs({ theme: id });
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative app-no-drag">
      <button
        data-testid="theme-menu"
        ref={trigger}
        aria-expanded={open}
        aria-label={'Choose theme, current theme ' + current.name}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex h-7 items-center gap-1.5 rounded-md border border-line bg-ink-850/70 px-1.5 text-[10px] text-mist-faint transition-colors hover:border-line-strong hover:bg-ink-800 hover:text-mist',
          open && 'border-line-strong bg-ink-800 text-mist',
        )}
        title={`Theme: ${current.name}`}
      >
        <Palette size={11} />
        <ThemeSwatch theme={current} />
      </button>
      {open && (
        <>
          <div
            className="fixed inset-0 z-[70]"
            onMouseDown={() => setOpen(false)}
            aria-hidden
          />
          <div className="absolute right-0 top-full z-[80] mt-1.5 w-[334px] animate-slide-down overflow-hidden rounded-lg border border-line-strong bg-ink-800 shadow-panel">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <div className="flex items-center gap-1.5">
                <Palette size={11} className="text-accent" />
                <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-mist-faint">
                  Theme
                </span>
              </div>
              <span className="font-mono text-[8px] text-mist-ghost">{THEMES.length} presets</span>
            </div>
            <div className="px-2 pt-2">
              <ThemeFilters value={filter} onChange={setFilter} />
            </div>
            <div key={filter} className="thin-scrollbar max-h-[65vh] overflow-y-auto p-1.5">
              <div className="mb-1">
                <CustomThemeEditor compact onApplied={() => setOpen(false)} />
              </div>
              {(['dark', 'light'] as const).filter(mode => filter === 'all' || filter === mode).map((mode) => (
                <div key={mode}>
                  <div className="flex items-center gap-1 px-2 pb-1 pt-1 text-[8px] font-semibold uppercase tracking-[0.14em] text-mist-ghost">
                    {mode === 'dark' ? (
                      <Moon size={8} className="text-azure" />
                    ) : (
                      <Sun size={8} className="text-sand" />
                    )}
                    {mode === 'dark' ? 'Dark' : 'Light'}
                  </div>
                  {THEMES.filter((theme) => theme.mode === mode).map((theme) => {
                    const active = current.id === theme.id;
                    return (
                      <button
                        key={theme.id}
                        data-theme-option={theme.id}
                        aria-pressed={active}
                        onClick={() => choose(theme.id)}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors',
                          active ? 'bg-ink-750' : 'hover:bg-ink-750/60',
                        )}
                      >
                        <ThemeSwatch theme={theme} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium text-mist-bright">
                              {theme.name}
                            </span>
                            {theme.tag && (
                              <span className="rounded border border-line px-1 text-[8px] uppercase tracking-[0.1em] text-mist-faint">
                                {theme.tag}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-mist-dim">{theme.blurb}</div>
                        </div>
                        {active && <Check size={11} className="shrink-0 text-accent" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
