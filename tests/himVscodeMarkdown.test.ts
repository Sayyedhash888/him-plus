import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  renderInline,
  renderMarkdown,
} from '../vscode-extension/src/shared/markdown.ts';

test('escapes every character that could start markup', () => {
  assert.equal(escapeHtml(`<a href="x">&'</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

test('model output cannot inject a script tag', () => {
  const html = renderMarkdown('<script>alert(1)</script>');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('an img onerror payload stays text', () => {
  const html = renderMarkdown('<img src=x onerror=alert(1)>');
  assert.equal(html, '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
});

test('a javascript: link is dropped and only its label survives', () => {
  const html = renderInline('[click me](javascript:alert(1))');
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('click me'));
});

test('an https link is rendered with a safe rel and target', () => {
  const html = renderInline('[docs](https://example.com/a?b=1)');
  assert.ok(html.includes('href="https://example.com/a?b=1"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('target="_blank"'));
});

test('a data: url is not turned into a link', () => {
  const html = renderInline('[x](data:text/html,<script>alert(1)</script>)');
  assert.ok(!html.includes('href="data:'));
});

test('a bare url is autolinked', () => {
  const html = renderInline('see https://example.com for details');
  assert.ok(html.includes('<a href="https://example.com"'));
});

test('bold, italic, strikethrough and code spans render', () => {
  assert.ok(renderInline('**b**').includes('<strong>b</strong>'));
  assert.ok(renderInline('*i*').includes('<em>i</em>'));
  assert.ok(renderInline('~~s~~').includes('<del>s</del>'));
  assert.ok(renderInline('`code`').includes('<code>code</code>'));
});

test('a code span is protected from the other inline rules', () => {
  assert.equal(renderInline('`**not bold**`'), '<code>**not bold**</code>');
});

test('a file reference becomes an open-file button with its line', () => {
  const html = renderInline('look at `src/agent.ts:42`');
  assert.ok(html.includes('data-action="open-file"'));
  assert.ok(html.includes('data-path="src/agent.ts"'));
  assert.ok(html.includes('data-line="42"'));
});

test('a bare word in backticks is not treated as a file reference', () => {
  assert.equal(renderInline('`README.md`'), '<code>README.md</code>');
});

test('a fenced block carries its language and the copy/insert actions', () => {
  const html = renderMarkdown('```ts\nconst a = 1;\n```');
  assert.ok(html.includes('data-lang="ts"'));
  assert.ok(html.includes('data-action="copy-code"'));
  assert.ok(html.includes('data-action="insert-code"'));
  assert.ok(html.includes('<pre><code>const a = 1;</code></pre>'));
});

test('html inside a fenced block is escaped, not executed', () => {
  const html = renderMarkdown('```html\n<script>alert(1)</script>\n```');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('an unterminated fence still closes as a code block', () => {
  const html = renderMarkdown('```py\nprint(1)');
  assert.ok(html.includes('<pre><code>print(1)</code></pre>'));
});

test('headings, rules and blockquotes render', () => {
  assert.ok(renderMarkdown('## Title').includes('<h2>Title</h2>'));
  assert.ok(renderMarkdown('---').includes('<hr />'));
  assert.ok(renderMarkdown('> quoted').includes('<blockquote>'));
});

test('ordered and unordered lists render with the right tag', () => {
  assert.ok(renderMarkdown('- a\n- b').startsWith('<ul>'));
  assert.ok(renderMarkdown('1. a\n2. b').startsWith('<ol>'));
});

test('a nested list nests', () => {
  const html = renderMarkdown('- a\n  - b');
  assert.ok(html.includes('<li>a<ul><li>b</li></ul></li>'));
});

test('a markdown table renders with a header row', () => {
  const html = renderMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |');
  assert.ok(html.includes('<th>a</th>'));
  assert.ok(html.includes('<td>2</td>'));
});

test('a pipe in a paragraph is not mistaken for a table', () => {
  const html = renderMarkdown('a | b\nc');
  assert.ok(!html.includes('<table>'));
});

test('consecutive paragraph lines join with a break', () => {
  assert.equal(renderMarkdown('one\ntwo'), '<p>one<br />two</p>');
});

test('empty input renders nothing', () => {
  assert.equal(renderMarkdown(''), '');
  assert.equal(renderInline(''), '');
});
