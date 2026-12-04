import { ipcMain } from 'electron';
import type { WebFetchResult } from '../shared/types';

const MAX_DOWNLOAD_BYTES = 3 * 1024 * 1024;
const MAX_TEXT_CHARS = 60_000;
const FETCH_TIMEOUT_MS = 20_000;

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const num = Number(code);
      return Number.isFinite(num) && num > 0 && num < 0x10ffff
        ? String.fromCodePoint(num)
        : '';
    });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function selectMainHtml(html: string): string {
  const mainMatch =
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html) ||
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  if (mainMatch && stripTags(mainMatch[1]).length > 240) {
    return mainMatch[1];
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return bodyMatch ? bodyMatch[1] : html;
}

function htmlToText(html: string): { title: string; text: string } {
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
      const inline = decodeEntities(inner.replace(/<[^>]+>/g, '')).trim();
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

  body = decodeEntities(body)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  for (let i = 0; i < codeBlocks.length; i += 1) {
    body = body.replace(`__HIM_CODE_BLOCK_${i}__`, codeBlocks[i]);
  }
  return { title, text: body.replace(/\n{3,}/g, '\n\n').trim() };
}

function validateUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('The URL is not valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) URLs can be fetched.');
  }
  if (url.username || url.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  return url;
}

export async function fetchWebPage(rawUrl: string): Promise<WebFetchResult> {
  const url = validateUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) HIM+/0.1 (+local AI IDE)',
        Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5',
      },
    });
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    let raw = '';
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let downloaded = 0;
      while (downloaded < MAX_DOWNLOAD_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        downloaded += value.byteLength;
        raw += decoder.decode(value, { stream: true });
        if (downloaded >= MAX_DOWNLOAD_BYTES) {
          raw += '\n[... response truncated at 3 MB ...]';
          await reader.cancel().catch(() => undefined);
          break;
        }
      }
      raw += decoder.decode();
    }

    let title = '';
    let text = raw;
    if (contentType.includes('html') || /<html[\s>]/i.test(raw.slice(0, 500))) {
      const parsed = htmlToText(raw);
      title = parsed.title;
      text = parsed.text;
    }
    const truncated = text.length > MAX_TEXT_CHARS;
    if (truncated) text = text.slice(0, MAX_TEXT_CHARS);
    return {
      url: response.url || url.toString(),
      status: response.status,
      ok: response.ok,
      contentType,
      title,
      text,
      truncated,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Fetching ${url.toString()} timed out after ${FETCH_TIMEOUT_MS / 1000} seconds.`);
    }
    const message = (error as Error)?.message || 'unknown error';
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|ECONNRESET|EAI_AGAIN/i.test(message)) {
      throw new Error(`Could not reach ${url.toString()}: ${message}`);
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timer);
  }
}

export function registerWebIpc(): void {
  ipcMain.handle('web:fetch', (_event, url: string) => fetchWebPage(url));
}
