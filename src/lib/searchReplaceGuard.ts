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
  const message =
    matches > 0
      ? `Replace ${matches} occurrence${matches === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}.`
      : 'Replace every match in the workspace.';
  return {
    title: 'Replace all matches?',
    message,
    detail: truncated
      ? 'The search found more matches than are shown, so this list is incomplete.'
      : 'Files are rewritten on disk. This cannot be undone from HIM+.',
    confirmLabel: 'Replace all',
    danger: true,
  };
}
