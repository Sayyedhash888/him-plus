/**
 * Markdown → HTML for the HIM+ chat panel.
 *
 * Pure and dependency-free so it can be unit-tested outside the webview. The
 * renderer never passes model output through as HTML: every character is escaped
 * first and only the constructs below are re-introduced as markup, so a prompt
 * injection cannot inject a script tag or a `javascript:` link.
 *
 * Code blocks carry `data-lang` and action buttons; the webview handles clicks by
 * delegation, so no inline event handlers are emitted (the CSP forbids them).
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

const SAFE_URL = /^(https?:\/\/|mailto:|#)/i;

/** A code span or bare token that looks like `src/file.ts` or `src/file.ts:42`. */
const FILE_REF = /^[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]{1,8}(:\d+)?$/;

function codeSpanHtml(raw: string): string {
  const text = raw.trim();
  const match = FILE_REF.exec(text);
  if (match && /[\\/]/.test(text)) {
    const [pathPart, linePart] = text.split(':');
    const line = linePart ? Number(linePart) : 0;
    return (
      `<button class="fileref" data-action="open-file" data-path="${escapeHtml(pathPart)}"` +
      `${line ? ` data-line="${line}"` : ''}>${escapeHtml(text)}</button>`
    );
  }
  return `<code>${escapeHtml(raw)}</code>`;
}

/** Inline formatting for one already-unescaped segment (no code spans inside). */
function inlineSegment(segment: string): string {
  let html = escapeHtml(segment);
  html = html.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_all, label: string, url: string, title?: string) => {
      const href = decodeEntities(url);
      if (!SAFE_URL.test(href)) return label;
      const titleAttr = title ? ` title="${title}"` : '';
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"${titleAttr}>${label}</a>`;
    },
  );
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  html = html.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  html = html.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  html = html.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_all, lead: string, url: string) => {
    return `${lead}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });
  return html;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Inline pass: code spans are protected from every other rule. */
export function renderInline(source: string): string {
  const parts = String(source ?? '').split(/(`+)/);
  let html = '';
  let fence = '';
  let buffer = '';
  for (const part of parts) {
    if (/^`+$/.test(part)) {
      if (!fence) {
        html += inlineSegment(buffer);
        buffer = '';
        fence = part;
      } else if (part.length >= fence.length) {
        html += codeSpanHtml(buffer);
        buffer = '';
        fence = '';
      } else {
        buffer += part;
      }
      continue;
    }
    buffer += part;
  }
  if (fence) html += inlineSegment(`${fence}${buffer}`);
  else html += inlineSegment(buffer);
  return html;
}

function codeBlockHtml(language: string, code: string): string {
  const lang = language.trim().slice(0, 24);
  const label = lang || 'text';
  return (
    `<div class="codeblock" data-lang="${escapeHtml(lang)}">` +
    `<div class="codeblock-head"><span class="codeblock-lang">${escapeHtml(label)}</span>` +
    `<span class="codeblock-actions">` +
    `<button class="codeblock-btn" data-action="copy-code" title="Copy code" aria-label="Copy code"><i class="codicon codicon-copy" aria-hidden="true"></i></button>` +
    `<button class="codeblock-btn" data-action="insert-code" title="Insert at the cursor" aria-label="Insert at the cursor"><i class="codicon codicon-insert" aria-hidden="true"></i></button>` +
    `</span></div>` +
    `<pre><code>${escapeHtml(code)}</code></pre></div>`
  );
}

function listHtml(lines: string[], indent: number): string {
  const ordered = /^\s*\d+[.)]\s+/.test(lines[0] || '');
  const tag = ordered ? 'ol' : 'ul';
  const depthOf = (spaces: string): number =>
    Math.floor(spaces.replace(/\t/g, '  ').length / 2);

  let html = `<${tag}>`;
  let index = 0;
  while (index < lines.length) {
    const match = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(lines[index]);
    if (!match) {
      index += 1;
      continue;
    }
    index += 1;
    const parts: string[] = [renderInline(match[2])];
    const nested: string[] = [];
    while (index < lines.length) {
      const next = /^(\s*)(?:[-*+]|\d+[.)])\s+/.exec(lines[index]);
      if (!next) {
        if (!lines[index].trim()) break;
        parts.push(renderInline(lines[index].trim()));
        index += 1;
        continue;
      }
      if (depthOf(next[1]) <= indent) break;
      nested.push(lines[index]);
      index += 1;
    }
    html += `<li>${parts.join('<br />')}${nested.length ? listHtml(nested, indent + 1) : ''}</li>`;
  }
  return `${html}</${tag}>`;
}

function tableHtml(rows: string[]): string {
  const cells = (row: string): string[] =>
    row
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
  const header = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  const head = header.map((cell) => `<th>${renderInline(cell)}</th>`).join('');
  const bodyHtml = body
    .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`;
}

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$|^\s*(?:_\s*){3,}$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const TABLE_DIVIDER = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;

export function renderMarkdown(source: string): string {
  const lines = String(source ?? '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[2][0];
      const code: string[] = [];
      index += 1;
      while (index < lines.length) {
        const closing = new RegExp(`^\\s*${marker}{3,}\\s*$`).exec(lines[index]);
        if (closing) {
          index += 1;
          break;
        }
        code.push(lines[index]);
        index += 1;
      }
      html.push(codeBlockHtml(fence[3] || '', code.join('\n')));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length, 6);
      html.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      index += 1;
      continue;
    }

    if (RULE.test(line)) {
      html.push('<hr />');
      index += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoted.push(lines[index].replace(/^\s*>\s?/, ''));
        index += 1;
      }
      html.push(`<blockquote>${renderMarkdown(quoted.join('\n'))}</blockquote>`);
      continue;
    }

    if (line.includes('|') && index + 1 < lines.length && TABLE_DIVIDER.test(lines[index + 1])) {
      const rows: string[] = [];
      while (index < lines.length && lines[index].includes('|')) {
        rows.push(lines[index]);
        index += 1;
      }
      html.push(tableHtml(rows));
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const items: string[] = [];
      while (index < lines.length && (LIST_ITEM.test(lines[index]) || /^\s{2,}\S/.test(lines[index]))) {
        items.push(lines[index]);
        index += 1;
      }
      html.push(listHtml(items, 0));
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !FENCE.test(lines[index]) &&
      !HEADING.test(lines[index]) &&
      !RULE.test(lines[index]) &&
      !LIST_ITEM.test(lines[index]) &&
      !/^\s*>\s?/.test(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    html.push(`<p>${paragraph.map((entry) => renderInline(entry.trim())).join('<br />')}</p>`);
  }

  return html.join('');
}
