import type { ConfirmOptions } from '@shared/types';

/**
 * Confirmation copy for search-and-replace across the workspace.
 *
 * Replace-all rewrites files on disk without a per-file review step, so the
 * dialog has to state the scale of the edit before it happens.
 */
export function buildReplaceConfirmation(input: {
  matches: number;
  files: number;
  truncated: boolean;
}): ConfirmOptions {
  const { matches, files, truncated } = input;
  // The search lists one match per line, so the count is lines, not occurrences;
  // the replace itself rewrites every occurrence on those lines.
  const message =
    matches > 0
      ? `Replace matches on ${matches} line${matches === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}.`
      : 'Replace every match in the workspace.';
  const coverage = 'Every occurrence on those lines is replaced.';
  return {
    title: 'Replace all matches?',
    message,
    detail: truncated
      ? `The search found more matches than are shown, so this list is incomplete. ${coverage}`
      : `${coverage} Files are rewritten on disk. This cannot be undone from HIM+.`,
    confirmLabel: 'Replace all',
    danger: true,
  };
}
