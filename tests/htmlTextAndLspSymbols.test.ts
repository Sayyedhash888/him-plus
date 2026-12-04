import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText } from '../electron/htmlText.ts';
import { mapDocumentSymbols } from '../electron/lspClient.ts';

/* ------------------------------------------------------------------ *
 * Defect 1: extracted code blocks must be reinserted byte-for-byte.
 * String replacements expand $&, $1, $$, $` and $'.
 * ------------------------------------------------------------------ */

// Contains every replacement pattern that String.prototype.replace expands.
const DOLLAR_SOURCE = "echo $& and $1 and $$ and $` and $'";

test('a fenced code block containing $-patterns is reinserted byte-for-byte', () => {
  const html = `<html><body><pre><code class="language-bash">${DOLLAR_SOURCE}</code></pre></body></html>`;
  const { text } = htmlToText(html);
  assert.equal(text, '```bash\n' + DOLLAR_SOURCE + '\n```');
});

test('multiple fenced code blocks keep their $-patterns and their order', () => {
  const first = 'printf "%s" "$&"';
  const second = 'regex: /(\\d+)\\1/ and "$$" and $` and $\'';
  const html =
    '<html><body>' +
    `<p>before</p><pre><code class="language-bash">${first}</code></pre>` +
    `<p>between</p><pre><code class="language-sh">${second}</code></pre>` +
    '<p>after</p>' +
    '</body></html>';
  const { text } = htmlToText(html);
  assert.ok(text.includes('```bash\n' + first + '\n```'), `first block corrupted: ${JSON.stringify(text)}`);
  assert.ok(text.includes('```sh\n' + second + '\n```'), `second block corrupted: ${JSON.stringify(text)}`);
  assert.ok(text.indexOf(first) < text.indexOf(second), 'block order changed');
});

/* ------------------------------------------------------------------ *
 * Defect 2: every HTML entity must be decoded exactly once.
 * ------------------------------------------------------------------ */

const ENTITY_SAMPLE = '&amp;lt; &amp;amp; &lt;';
const ENTITY_EXPECTED = '&lt; &amp; <';

test('entities in body text are decoded exactly once', () => {
  const { text } = htmlToText(`<html><body><div>${ENTITY_SAMPLE}</div></body></html>`);
  assert.equal(text, ENTITY_EXPECTED);
});

test('entities in headings are decoded exactly once', () => {
  const { text } = htmlToText(`<html><body><h1>${ENTITY_SAMPLE}</h1></body></html>`);
  assert.equal(text, '# ' + ENTITY_EXPECTED);
});

test('entities in link labels are decoded exactly once', () => {
  const { text } = htmlToText(
    `<html><body><a href="https://example.com/">${ENTITY_SAMPLE}</a></body></html>`,
  );
  assert.equal(text, `[${ENTITY_EXPECTED}](https://example.com/)`);
});

test('entities in inline code are decoded exactly once', () => {
  const { text } = htmlToText(`<html><body><p>value: <code>${ENTITY_SAMPLE}</code></p></body></html>`);
  assert.equal(text, 'value: `' + ENTITY_EXPECTED + '`');
});

test('entities in fenced code blocks are decoded exactly once', () => {
  const { text } = htmlToText(
    `<html><body><pre><code class="language-js">const a = "${ENTITY_SAMPLE}";</code></pre></body></html>`,
  );
  assert.equal(text, '```js\nconst a = "' + ENTITY_EXPECTED + '";\n```');
});

test('entities in the document title are decoded exactly once', () => {
  const { title } = htmlToText(
    `<html><head><title>${ENTITY_SAMPLE}</title></head><body>x</body></html>`,
  );
  assert.equal(title, ENTITY_EXPECTED);
});

/* ------------------------------------------------------------------ *
 * Defect 3: symbol traversal must terminate on cyclic / absurdly deep
 * documentSymbol responses instead of overflowing the stack.
 * ------------------------------------------------------------------ */

function range(line: number) {
  return { start: { line, character: 0 }, end: { line: line + 1, character: 0 } };
}

test('a self-referential children graph does not overflow the stack', () => {
  const cyclic: any = { name: 'root', kind: 5, selectionRange: range(0) };
  cyclic.children = [cyclic];
  const out = mapDocumentSymbols([cyclic]);
  assert.ok(Array.isArray(out));
  assert.equal(out.length, 1, 'a cycle must be visited exactly once');
  assert.equal(out[0].name, 'root');
  assert.equal(out[0].kind, 'class');
});

test('a mutual children cycle does not overflow the stack', () => {
  const a: any = { name: 'a', kind: 12, selectionRange: range(0) };
  const b: any = { name: 'b', kind: 12, selectionRange: range(1) };
  a.children = [b];
  b.children = [a];
  const out = mapDocumentSymbols([a]);
  assert.equal(out.length, 2, 'each node in the cycle must be emitted once');
  assert.deepEqual(out.map((s) => s.name), ['a', 'b']);
});

test('a pathologically deep children chain is truncated instead of crashing', () => {
  const DEPTH = 50_000;
  const head: any = { name: 'sym-0', kind: 12, selectionRange: range(0) };
  let node = head;
  for (let i = 1; i < DEPTH; i += 1) {
    const child: any = { name: `sym-${i}`, kind: 12, selectionRange: range(i) };
    node.children = [child];
    node = child;
  }
  const out = mapDocumentSymbols([head]);
  assert.ok(out.length > 0, 'truncation must still return the shallow symbols');
  assert.ok(out.length < DEPTH, 'the traversal must be capped');
  assert.ok(out.length <= 128, `expected a bounded result, got ${out.length}`);
  assert.equal(out[0].name, 'sym-0');
});

test('a normal symbol tree is still mapped exactly as before', () => {
  const raw = [
    {
      name: 'MyClass',
      kind: 5,
      selectionRange: { start: { line: 0, character: 6 }, end: { line: 0, character: 13 } },
      children: [
        {
          name: 'method',
          kind: 6,
          range: { start: { line: 1, character: 2 }, end: { line: 3, character: 3 } },
          children: [{ name: 'inner', kind: 13, range: { start: { line: 2, character: 4 }, end: { line: 2, character: 9 } } }],
        },
        { name: 'field', kind: 8, location: { range: { start: { line: 5, character: 0 }, end: { line: 5, character: 5 } } } },
      ],
    },
    { name: 'noRange', kind: 12 },
    { name: 'explicitContainer', kind: 12, containerName: 'outer', range: { start: { line: 9, character: 0 }, end: { line: 9, character: 4 } } },
  ];
  assert.deepEqual(mapDocumentSymbols(raw), [
    {
      name: 'MyClass',
      kind: 'class',
      range: { start: { line: 0, character: 6 }, end: { line: 0, character: 13 } },
      containerName: undefined,
    },
    {
      name: 'method',
      kind: 'method',
      range: { start: { line: 1, character: 2 }, end: { line: 3, character: 3 } },
      containerName: 'MyClass',
    },
    {
      name: 'inner',
      kind: 'variable',
      range: { start: { line: 2, character: 4 }, end: { line: 2, character: 9 } },
      containerName: 'method',
    },
    {
      name: 'field',
      kind: 'field',
      range: { start: { line: 5, character: 0 }, end: { line: 5, character: 5 } },
      containerName: 'MyClass',
    },
    {
      name: 'explicitContainer',
      kind: 'function',
      range: { start: { line: 9, character: 0 }, end: { line: 9, character: 4 } },
      containerName: 'outer',
    },
  ]);
});

test('non-array documentSymbol payloads map to an empty list', () => {
  assert.deepEqual(mapDocumentSymbols(null), []);
  assert.deepEqual(mapDocumentSymbols({ name: 'x' }), []);
  assert.deepEqual(mapDocumentSymbols('nope'), []);
});
