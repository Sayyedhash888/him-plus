export interface Snippet {
  title: string;
  prefix: string;
  body: string;
  languages: string[];
}

export interface Pack {
  name: string;
  enabled: boolean;
  source: string;
}

export function parseSnippets(source: string): Snippet[] {
  if (source.length > 128 * 1024) throw Error('Choose a pack under 128 KB.');
  const data = JSON.parse(source.replace(/^\uFEFF/, ''));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected named snippets in a JSON object.');
  const result: Snippet[] = [];
  for (const [title, value] of Object.entries(data)) {
    const item = value as { prefix?: unknown; body?: unknown; scope?: unknown };
    const prefixes = Array.isArray(item?.prefix) ? item.prefix : [item?.prefix];
    const body = Array.isArray(item?.body) && item.body.every(line => typeof line === 'string')
      ? item.body.join('\n') : item?.body;
    if (!title.trim() || !prefixes.length || typeof body !== 'string' || !body.trim() ||
        (item?.scope !== undefined && typeof item.scope !== 'string')) {
      throw Error('Invalid snippet "' + title.slice(0, 60) + '". Check prefix, scope and body.');
    }
    const languages = (item.scope || '').split(',').map(s => s.trim()).filter(Boolean);
    for (const prefix of prefixes) {
      if (typeof prefix !== 'string' || !prefix.trim() || prefix.length > 80) throw Error('Invalid prefix in ' + title);
      if (result.length >= 250) throw Error('A pack can have up to 250 prefixes.');
      result.push({ title, prefix, body, languages });
    }
  }
  if (!result.length) throw Error('This pack has no snippets.');
  return result;
}

export const starterPack: Pack = {
  name: 'HIM+ Essentials',
  enabled: true,
  source: JSON.stringify({
    'Log a value': { prefix: 'hlog', scope: 'javascript,typescript,javascriptreact,typescriptreact', body: 'console.log(${1:value});$0' },
    'Async function': { prefix: 'hasync', scope: 'javascript,typescript,javascriptreact,typescriptreact', body: ['async function ${1:run}($2) {', '\t$0', '}'] },
    'Python entry point': { prefix: 'hmain', scope: 'python', body: ['def main():', '\t${1:pass}', '', 'if __name__ == "__main__":', '\tmain()$0'] },
    'Python test': { prefix: 'htest', scope: 'python', body: ['def test_${1:example}():', '\tassert ${2:actual} == ${3:expected}$0'] },
  }),
};
