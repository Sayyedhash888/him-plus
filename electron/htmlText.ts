/**
 * Pure HTML -> plain-text conversion helpers.
 *
 * Electron-free by design so node:test can exercise them directly; electron/web.ts
 * imports this module instead of carrying its own copy of the logic.
 */

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
};

/**
 * Decodes HTML entities in a single left-to-right pass.
 *
 * The replaced text is never rescanned, so `&amp;lt;` decodes to `&lt;` (and not
 * to `<`), and `&amp;amp;` decodes to `&amp;`.
 */
export function decodeEntities(value: string): string {
  return value.replace(
    /&(nbsp|amp|lt|gt|quot|#[0-9]+|#[xX][0-9a-fA-F]+);/gi,
    (match: string, body: string) => {
      const lower = body.toLowerCase();
      if (!lower.startsWith('#')) return NAMED_ENTITIES[lower] ?? match;
      const code =
        lower[1] === 'x' ? Number.parseInt(lower.slice(2), 16) : Number(lower.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    },
  );
}

/**
 * Removes tags and collapses whitespace. Entities are intentionally left intact:
 * htmlToText decodes the whole document body exactly once, so decoding here would
 * decode any text routed through this helper a second time.
 */
export function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function selectMainHtml(html: string): string {
  const mainMatch =
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html) ||
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  if (mainMatch && stripTags(mainMatch[1]).length > 240) {
    return mainMatch[1];
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return bodyMatch ? bodyMatch[1] : html;
}

export function htmlToText(html: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, '')).trim() : '';

  let body = selectMainHtml(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Preserve fenced code blocks before collapsing whitespace.
  const codeBlocks: string[] = [];
  body = body.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_match, inner: string) => {
    const langMatch = /class=["'][^"']*language-([a-z0-9_-]+)/i.exec(inner);
    const lang = langMatch ? langMatch[1] : '';
    const code = decodeEntities(inner.replace(/<[^>]+>/g, '')).replace(/^\n+|\n+$/g, '');
    const token = `__HIM_CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push(`\n\`\`\`${lang}\n${code}\n\`\`\`\n`);
    return token;
  });

  body = body
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
      // Left undecoded on purpose: the single decodeEntities pass below covers it.
      const inline = inner.replace(/<[^>]+>/g, '').trim();
      return inline ? `\`${inline}\`` : '';
    })
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
      const heading = stripTags(inner);
      return heading ? `\n\n${'#'.repeat(Number(level))} ${heading}\n` : '\n';
    })
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
      const label = stripTags(inner);
      if (!label) return '';
      if (/^(javascript:|#)/i.test(href.trim())) return label;
      return `[${label}](${href.trim()})`;
    })
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/section|\/article|\/blockquote)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<t[dh][^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');

  // Single decode pass over the whole body. Code blocks were already decoded once
  // when they were extracted, so they must not be decoded again here.
  body = decodeEntities(body)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  for (let i = 0; i < codeBlocks.length; i += 1) {
    // A function replacement is mandatory: a string replacement would expand $&,
    // $1, $$, $` and $' inside the extracted source and corrupt it.
    body = body.replace(`__HIM_CODE_BLOCK_${i}__`, () => codeBlocks[i]);
  }
  return { title, text: body.replace(/\n{3,}/g, '\n\n').trim() };
}
