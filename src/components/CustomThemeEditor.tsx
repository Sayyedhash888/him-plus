import { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { contrast } from '../lib/themeBuilder';
import { createCustomTheme, normalizeCustomColors, normalizeHex, themePreviewColors } from '../lib/themes';
import { useAppTheme } from '../lib/useTheme';
import { useConfigStore } from '../store/config';
import { Button } from './ui';
import { cn } from '../lib/utils';

const labels = ['Background', 'Panels', 'Borders', 'Accent'];

export function CustomThemeEditor({ compact, onApplied }: { compact?: boolean; onApplied?(): void }) {
  const current = useAppTheme();
  const saved = useConfigStore(state => state.config?.prefs.customTheme);
  const setPrefs = useConfigStore(state => state.setPrefs);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const initial = saved ?? themePreviewColors(current);
  const values = open ? draft : initial;
  const valid = normalizeCustomColors(values);
  const colors = valid ?? initial;
  const preview = open ? createCustomTheme(colors) : null;
  const apply = () => {
    if (!valid) return;
    setPrefs({ theme: 'custom', customTheme: valid });
    setOpen(false);
    onApplied?.();
  };

  return (
    <section className="rounded-lg border border-line bg-ink-850" aria-label="Custom theme">
      <div className="flex items-center gap-1.5 px-2.5 py-2">
        <button type="button" aria-expanded={open} data-testid="custom-theme"
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-mist-bright"
          onClick={() => { setDraft(initial); setOpen(!open); }}>
          <SlidersHorizontal size={14} aria-hidden />
          Custom
          <span className="flex overflow-hidden rounded border border-line-strong" aria-hidden>
            {colors.map((color, i) => <span key={i} className="h-3 w-3" style={{ backgroundColor: color }} />)}
          </span>
          <ChevronDown size={13} className={cn('text-mist-dim', open && 'rotate-180')} aria-hidden />
        </button>
        {!open && saved && (current.id === 'custom'
          ? <span className="text-[11px] text-mist-dim">Active</span>
          : <Button size="xs" onClick={apply}>Use saved</Button>)}
      </div>
      {open && preview && (
        <div className="px-2.5 pb-2.5">
          <div className={cn('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-4')}>
            {labels.map((label, i) => {
              const parsed = normalizeHex(values[i]);
              const update = (value: string) => setDraft(previous => previous.map((v, j) => i === j ? value : v));
              return (
                <div key={label}>
                  <label htmlFor={'custom-' + label} className="text-[11px] text-mist">{label}</label>
                  <div className={cn('mt-1 flex items-center gap-1 rounded border bg-ink-950 px-1 focus-within:ring-1 focus-within:ring-mist-dim',
                    parsed ? 'border-line-strong' : 'border-coral')}>
                    <input type="color" value={parsed || initial[i]} aria-label={'Pick ' + label.toLowerCase()}
                      className="h-7 w-7 shrink-0 cursor-pointer bg-transparent" onChange={event => update(event.target.value.toUpperCase())} />
                    <input type="text" id={'custom-' + label} value={values[i]} aria-invalid={!parsed}
                      placeholder="#RRGGBB" autoComplete="off" spellCheck={false}
                      className="min-w-0 flex-1 select-text bg-transparent py-1.5 font-mono text-xs text-mist-bright outline-none"
                      onChange={event => update(event.target.value)}
                      onBlur={() => { if (parsed) update(parsed); }}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex overflow-hidden rounded-md border text-[11px]"
            style={{ backgroundColor: colors[0], color: preview.editor.foreground, borderColor: colors[2] }}>
            <div className="border-r px-2 py-3" style={{ backgroundColor: colors[1], borderColor: colors[2] }}>
              <span className="block border-l-2 pl-1.5" style={{ borderColor: colors[3] }}>main.ts</span>
            </div>
            <div className="min-w-0 flex-1 px-2 py-2.5 font-mono leading-5">
              <span style={{ color: preview.editor.syntax.keyword }}>const</span> title = <span style={{ color: preview.editor.syntax.string }}>'HIM+'</span>
              <br /><span style={{ color: preview.editor.syntax.functionName }}>start</span>(title)
            </div>
            <span className="m-2 self-start rounded px-2 py-1 font-medium" style={{ backgroundColor: colors[3], color: colors[0] }}>Run</span>
          </div>
          {!valid ? <p role="alert" className="mt-2 text-[11px] text-coral">Enter 3 or 6 hex digits per color, such as #38A or #3388AA.</p>
            : Math.min(contrast(colors[0], preview.colors.mistBright), contrast(colors[1], preview.colors.mistBright)) < 4.5
              ? <p role="status" className="mt-2 text-[11px] text-sand">Text may be hard to read. Try two light or two dark surfaces.</p>
              : Math.min(contrast(colors[0], colors[3]), contrast(colors[1], colors[3])) < 4.5
                ? <p role="status" className="mt-2 text-[11px] text-sand">Low accent contrast. Check the Run button before applying.</p>
                : null}
          <div className="mt-2 flex flex-wrap items-center justify-end gap-1">
            <Button size="xs" variant="ghost" className="mr-auto" onClick={() => setDraft(themePreviewColors(current))}>Use current</Button>
            <Button size="xs" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="xs" data-testid="apply-custom" disabled={!valid} onClick={apply}>Save &amp; apply</Button>
          </div>
        </div>
      )}
    </section>
  );
}
