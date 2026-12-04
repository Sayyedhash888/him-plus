/**
 * Pure (electron-free) logic shared by workspace search and search-and-replace.
 *
 * Kept free of `electron` imports so it can be unit-tested under plain Node;
 * `fsops.ts` keeps only the IPC wiring and the file-system traversal.
 */

export interface MatchPatternOptions {
  query: unknown;
  regex?: boolean;
  caseSensitive?: boolean;
}

/** Hard cap on the matches `search:run` may hand back to the renderer. */
export const MAX_SEARCH_RESULTS = 500;

/**
 * Cap for the scan behind a replace. A replace must cover *every* match, so it
 * may not reuse the search clamp; anything beyond this is reported as
 * truncated and refused rather than silently replaced partially.
 */
export const REPLACE_MATCH_LIMIT = 100_000;

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Builds the matcher used by BOTH search and replace, so the two can never
 * disagree about what a query means.
 */
export function buildMatchPattern(options: MatchPatternOptions): RegExp {
  const query = options?.query;
  if (typeof query !== 'string' || !query.trim()) {
    throw new Error('Search query is required.');
  }
  const flags = options.caseSensitive ? 'g' : 'gi';
  try {
    return new RegExp(options.regex ? query : escapeRegExp(query), flags);
  } catch (error) {
    throw new Error(`Invalid regular expression: ${(error as Error).message}`);
  }
}

/** The clamp applied to the renderer-supplied `maxResults` of a search. */
export function clampSearchResults(requested?: number): number {
  return Math.max(1, Math.min(requested ?? 200, MAX_SEARCH_RESULTS));
}

export interface ReplaceTextResult {
  text: string;
  replacements: number;
  changed: boolean;
}

/** Splitting on a captured group keeps every line break in the odd slots. */
const LINE_BREAK = /(\r?\n)/;

/**
 * Applies `pattern` to `text` line by line — the same unit the search matches
 * against — so `^` / `$` and "a match never spans a line break" mean exactly
 * what the search panel showed the user. Line endings (LF or CRLF) are kept
 * verbatim.
 */
export function replaceInText(
  text: string,
  pattern: RegExp,
  replacement: string,
  expandCaptureGroups = false,
): ReplaceTextResult {
  const global = pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`);
  const parts = text.split(LINE_BREAK);
  let replacements = 0;

  // Even indices hold line content, odd indices hold the separators.
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i];
    if (!line) continue;
    global.lastIndex = 0;
    parts[i] = line.replace(global, (...args: unknown[]) => {
      replacements += 1;
      if (!expandCaptureGroups) return replacement;
      return replacement.replace(/\$(\d+)/g, (_match, group: string) => {
        const value = args[Number(group)];
        return typeof value === 'string' ? value : '';
      });
    });
  }

  const next = parts.join('');
  return { text: next, replacements, changed: replacements > 0 && next !== text };
}

export function uniqueMatchPaths(matches: readonly { path: string }[]): string[] {
  return [...new Set(matches.map((match) => match.path))];
}

export interface ReplaceCoverage {
  truncated: boolean;
  skippedPaths?: readonly string[];
}

/**
 * A replace either covers every match or fails loudly — it never reports
 * success on a partial edit.
 */
export function assertReplaceIsComplete(coverage: ReplaceCoverage): void {
  if (coverage?.truncated) {
    throw new Error(
      'Replace aborted: the match set was truncated, so some matches would have been left ' +
        'untouched. Narrow the search query (fewer matches, or a more specific pattern) and run the replace again. No files were changed.',
    );
  }
  const skipped = coverage?.skippedPaths ?? [];
  if (skipped.length > 0) {
    const listed = skipped.slice(0, 5).join(', ');
    const more = skipped.length > 5 ? `, and ${skipped.length - 5} more` : '';
    throw new Error(
      `Replace is incomplete: ${skipped.length} file(s) with matches could not be updated (${listed}${more}). Fix access to those files and run the replace again.`,
    );
  }
}
