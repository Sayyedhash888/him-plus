import { create } from 'zustand';
import { parseSnippets, starterPack, type Pack } from '../lib/snippetPacks';
import { monaco } from '../lib/monaco-setup';
import { toast } from './toast';

const storageKey = 'him.snippetPacks.v1';

function restore(): Pack[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (Array.isArray(saved) && saved.length <= 24 && saved.every(pack =>
      typeof pack?.name === 'string' && typeof pack.enabled === 'boolean' &&
      typeof pack.source === 'string' && parseSnippets(pack.source).length > 0)) return saved;
  } catch {
    toast('error', 'Could not restore your local snippet packs.');
  }
  return [starterPack];
}

export const useExtensions = create<{ packs: Pack[]; update(packs: Pack[]): void }>()(set => ({
  packs: restore(),
  update(packs) {
    try {
      if (packs.length > 24) throw Error('Remove a pack before adding another. The limit is 24.');
      localStorage.setItem(storageKey, JSON.stringify(packs));
      set({ packs });
    } catch (error) {
      toast('error', String(error), 'Could not save extensions');
    }
  },
}));

export function registerSnippetPacks(packs: Pack[]) {
  const snippets = packs.filter(pack => pack.enabled).flatMap(pack => parseSnippets(pack.source));
  if (!snippets.length) return;
  const languages = new Set(snippets.flatMap(s => s.languages.length ? s.languages : ['*']));
  const provider = monaco.languages.registerCompletionItemProvider([...languages], {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, position.column);
      const language = model.getLanguageId();
      return { suggestions: snippets
        .filter(s => !s.languages.length || s.languages.includes(language))
        .map(s => ({
          label: s.prefix, detail: s.title, range,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: s.body,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        })) };
    },
  });
  return () => provider.dispose();
}
