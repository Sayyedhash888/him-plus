import { useMemo, useRef, useState } from 'react';
import { FileCode2, Upload } from 'lucide-react';
import { parseSnippets, starterPack } from '../../lib/snippetPacks';
import { useExtensions } from '../../store/extensions';
import { Button, SectionLabel, Toggle } from '../ui';

export function ExtensionsPane() {
  const { packs, update } = useExtensions();
  const picker = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [remove, setRemove] = useState('');
  const entries = useMemo(() => packs.map(pack => ({ pack, items: parseSnippets(pack.source) })), [packs]);
  const needle = query.trim().toLowerCase();
  const visible = entries.map(({ pack, items }) => ({
    pack, items: items.filter(item =>
      [pack.name, item.title, item.prefix, ...item.languages].join(' ').toLowerCase().includes(needle)),
  })).filter(entry => entry.items.length);

  async function importPack(file: File) {
    setError('');
    try {
      if (file.size > 128 * 1024) throw Error('Choose a pack under 128 KB.');
      const source = await file.text();
      parseSnippets(source);
      const current = useExtensions.getState().packs;
      if (current.some(pack => pack.name === file.name)) throw Error('A pack with this name already exists.');
      update([...current, { name: file.name, source, enabled: false }]);
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read this pack.');
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-3">
        <SectionLabel>Extensions</SectionLabel>
        <Button size="xs" icon={<Upload size={12} />} onClick={() => picker.current?.click()}>Import</Button>
        <input type="file" hidden ref={picker} accept=".json,.code-snippets" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importPack(file);
        }} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3 text-xs">
        <input type="search" aria-label="Search snippets" className="w-full rounded border border-line bg-ink-950 px-2 py-1.5 focus:border-accent"
          placeholder="Find a snippet or language" value={query} onChange={event => setQuery(event.target.value)} />
        {error && <p role="alert" className="mt-2 break-words text-sand">{error}</p>}
        <p className="mb-2 mt-4 text-[11px] font-medium text-mist-dim">Local snippet packs · {packs.filter(p => p.enabled).length} enabled</p>
        {visible.map(({ pack, items }) => (
          <section key={pack.name} className="mb-3 overflow-hidden rounded-md border border-line">
            <div className="flex items-center gap-2 bg-ink-850 px-2 py-2.5">
              <FileCode2 size={15} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1 truncate font-medium" title={pack.name}>{pack.name}</span>
              <Toggle label={'Enable ' + pack.name} checked={pack.enabled}
                onChange={enabled => update(packs.map(p => p === pack ? { ...p, enabled } : p))} />
            </div>
            {items.map((item, index) => (
              <details key={item.title + index} className="border-t border-line px-2 py-2">
                <summary className="cursor-pointer break-words text-mist-dim">
                  <code className="mr-1 text-accent-soft">{item.prefix}</code> {item.title}
                </summary>
                <div className="mt-2 break-words text-[11px] text-mist-dim">{item.languages.join(', ') || 'All languages'}</div>
                <pre className="mt-1 max-h-44 select-text overflow-auto rounded bg-ink-950 p-2 text-[11px]">{item.body}</pre>
              </details>
            ))}
            {pack.name !== starterPack.name && <div className="flex justify-end gap-1 border-t border-line p-1">
              {remove === pack.name && <Button size="xs" onClick={() => setRemove('')}>Cancel</Button>}
              <Button size="xs" variant={remove === pack.name ? 'danger' : 'ghost'} onClick={() => {
                if (remove !== pack.name) return setRemove(pack.name);
                update(packs.filter(p => p !== pack));
                setRemove('');
              }}>{remove === pack.name ? 'Confirm removal' : 'Remove'}</Button>
            </div>}
          </section>
        ))}
        {!visible.length && <p className="my-4">No matching snippets.</p>}
        <p className="text-[11px] leading-relaxed text-mist-dim">
          Type a prefix in the editor and press Ctrl+Space. Import JSON or .code-snippets files, preview their contents, then enable the pack.
        </p>
      </div>
    </div>
  );
}
