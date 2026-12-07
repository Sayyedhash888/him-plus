/**
 * Edit proposals: locating a replacement in a file and rendering the diff the
 * chat panel shows before the user applies it.
 *
 * Pure and `vscode`-free so it is unit-testable; the extension host owns the file
 * writes, this module owns the decision of *what* would change.
 */

export interface EditProposal {
  path: string;
  oldText: string;
  newText: string;
  explanation?: string;
}

export type EditOutcome =
  | { ok: true; text: string; start: number; end: number }
  | { ok: false; reason: 'empty-old' | 'not-found' | 'ambiguous'; matches: number };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A regex that matches `oldText` in a file whose line endings may differ from the
 * proposal's, so offsets come back in the *file's* coordinates (what a
 * `WorkspaceEdit` range needs) rather than in a normalised copy.
 */
function needlePattern(oldText: string): RegExp {
  const body = escapeRegExp(oldText.replace(/\r\n/g, '\n')).replace(/\n/g, '\\r?\\n');
  return new RegExp(body, 'g');
}

export type EditLocation =
  | { ok: true; start: number; end: number }
  | { ok: false; reason: 'empty-old' | 'not-found' | 'ambiguous'; matches: number };

/** Where `oldText` sits in `text`, refusing zero and multiple matches. */
export function locateEdit(text: string, oldText: string): EditLocation {
  if (!oldText) return { ok: false, reason: 'empty-old', matches: 0 };
  const pattern = needlePattern(oldText);
  const first = pattern.exec(text);
  if (!first) return { ok: false, reason: 'not-found', matches: 0 };
  const second = pattern.exec(text);
  if (second) return { ok: false, reason: 'ambiguous', matches: 2 };
  return { ok: true, start: first.index, end: first.index + first[0].length };
}

/** Detects the dominant line ending so an applied edit keeps the file's style. */
function dominantEol(text: string): string {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  return crlf > lf ? '\r\n' : '\n';
}

function toLf(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Replaces `oldText` with `newText` and returns the whole updated document.
 *
 * Zero matches and several matches are both refusals: guessing which of three
 * identical blocks the model meant is how an "apply" silently edits the wrong
 * code.
 */
export function applyEdit(text: string, oldText: string, newText: string): EditOutcome {
  const located = locateEdit(text, oldText);
  if (!located.ok) return located;
  const eol = dominantEol(text);
  const replacement = toLf(newText);
  const encoded = eol === '\n' ? replacement : replacement.replace(/\n/g, '\r\n');
  return {
    ok: true,
    text: text.slice(0, located.start) + encoded + text.slice(located.end),
    start: located.start,
    end: located.end,
  };
}

export interface DiffLine {
  type: 'ctx' | 'add' | 'del' | 'hunk';
  text: string;
  oldLine?: number;
  newLine?: number;
}

/** Largest LCS table we are willing to build before falling back to a whole-file diff. */
const MAX_DIFF_CELLS = 4_000_000;

function lcsOps(a: string[], b: string[]): Array<{ type: 'ctx' | 'add' | 'del'; text: string }> {
  if (a.length === 0) return b.map((text) => ({ type: 'add' as const, text }));
  if (b.length === 0) return a.map((text) => ({ type: 'del' as const, text }));
  if (a.length * b.length > MAX_DIFF_CELLS) {
    return [
      ...a.map((text) => ({ type: 'del' as const, text })),
      ...b.map((text) => ({ type: 'add' as const, text })),
    ];
  }

  const width = b.length + 1;
  const table = new Int32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + (j + 1)] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + (j + 1)]);
    }
  }

  const ops: Array<{ type: 'ctx' | 'add' | 'del'; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ type: 'ctx', text: a[i] });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + (j + 1)]) {
      ops.push({ type: 'del', text: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) {
    ops.push({ type: 'del', text: a[i] });
    i += 1;
  }
  while (j < b.length) {
    ops.push({ type: 'add', text: b[j] });
    j += 1;
  }
  return ops;
}

/**
 * A unified diff with `context` unchanged lines around each change, numbered so
 * the panel can show real line numbers.
 */
export function diffLines(oldText: string, newText: string, context = 3): DiffLine[] {
  const a = toLf(oldText).split('\n');
  const b = toLf(newText).split('\n');
  const ops = lcsOps(a, b);

  const numbered: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  for (const op of ops) {
    if (op.type === 'ctx') {
      numbered.push({ type: 'ctx', text: op.text, oldLine, newLine });
      oldLine += 1;
      newLine += 1;
    } else if (op.type === 'del') {
      numbered.push({ type: 'del', text: op.text, oldLine });
      oldLine += 1;
    } else {
      numbered.push({ type: 'add', text: op.text, newLine });
      newLine += 1;
    }
  }

  const changed = numbered.some((line) => line.type !== 'ctx');
  if (!changed) return [];

  const keep = new Set<number>();
  numbered.forEach((line, index) => {
    if (line.type === 'ctx') return;
    for (let offset = -context; offset <= context; offset += 1) {
      const target = index + offset;
      if (target >= 0 && target < numbered.length) keep.add(target);
    }
  });

  const out: DiffLine[] = [];
  let previous = -1;
  const sorted = [...keep].sort((x, y) => x - y);
  for (const index of sorted) {
    if (previous !== -1 && index !== previous + 1) {
      const line = numbered[index];
      out.push({
        type: 'hunk',
        text: `@@ -${line.oldLine ?? line.newLine ?? 0} +${line.newLine ?? line.oldLine ?? 0} @@`,
      });
    }
    out.push(numbered[index]);
    previous = index;
  }
  return out;
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.type === 'add') added += 1;
    else if (line.type === 'del') removed += 1;
  }
  return { added, removed };
}

/** Compact +/- counts for a proposal without building the whole diff. */
export function changeSize(oldText: string, newText: string): { added: number; removed: number } {
  return diffStats(diffLines(oldText, newText, 0));
}
