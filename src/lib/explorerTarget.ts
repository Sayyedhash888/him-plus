export interface SelectedExplorerEntry {
  path: string;
  isDirectory: boolean;
}

export function normalizeExplorerPath(value: string): string {
  const normalized = value.replaceAll('\\', '/');
  if (/^[A-Za-z]:\/$/.test(normalized) || normalized === '/') return normalized;
  return normalized.replace(/\/+$/, '');
}

/**
 * Resolves which directory the Explorer header's "New file" / "New folder"
 * action should create inside: the selected folder, the parent folder of a
 * selected file, or the workspace root when nothing in the tree is selected.
 */
export function resolveExplorerCreateDir(
  workspace: string,
  selected: SelectedExplorerEntry | null,
): string {
  const root = normalizeExplorerPath(workspace);
  if (!selected) return root;
  const target = normalizeExplorerPath(selected.path);
  if (!target) return root;

  const rootLower = root.toLowerCase();
  const targetLower = target.toLowerCase();
  const rootPrefix = rootLower.endsWith('/') ? rootLower : `${rootLower}/`;
  if (targetLower !== rootLower && !targetLower.startsWith(rootPrefix)) {
    return root;
  }

  if (selected.isDirectory) return target;
  const slash = target.lastIndexOf('/');
  if (slash <= 0) return root;
  const parent = target.slice(0, slash);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}
