import { normalizeExplorerPath } from './explorerTarget.ts';

function pathKey(value: string): string {
  return normalizeExplorerPath(value).toLowerCase();
}

export function parentDirOf(filePath: string): string {
  const normalized = normalizeExplorerPath(filePath);
  const slash = normalized.lastIndexOf('/');
  if (slash <= 0) return normalized;
  const parent = normalized.slice(0, slash);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}

export function basenameOf(filePath: string): string {
  const normalized = normalizeExplorerPath(filePath);
  const slash = normalized.lastIndexOf('/');
  return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

export function toggleSelection(selected: string[], target: string): string[] {
  const normalized = normalizeExplorerPath(target);
  const targetKey = pathKey(normalized);
  const exists = selected.some((item) => pathKey(item) === targetKey);
  if (exists) {
    return selected.filter((item) => pathKey(item) !== targetKey);
  }
  return [...selected, normalized];
}

export function selectRange(
  visiblePaths: string[],
  anchor: string | null,
  target: string,
): string[] {
  const normalizedTarget = normalizeExplorerPath(target);
  const targetKey = pathKey(normalizedTarget);
  const targetIndex = visiblePaths.findIndex((item) => pathKey(item) === targetKey);
  if (targetIndex === -1) return [normalizedTarget];

  const anchorKey = anchor ? pathKey(anchor) : '';
  const anchorIndex = anchor ? visiblePaths.findIndex((item) => pathKey(item) === anchorKey) : -1;
  if (anchorIndex === -1) return [normalizedTarget];

  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return visiblePaths.slice(start, end + 1).map(normalizeExplorerPath);
}

/**
 * Removes any selected item that is a descendant of another selected folder,
 * so bulk move/delete never attempts to operate on a child after its parent.
 */
export function pruneNestedSelections(paths: string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of paths) {
    const norm = normalizeExplorerPath(item);
    const key = pathKey(norm);
    if (!norm || seen.has(key)) continue;
    seen.add(key);
    unique.push(norm);
  }
  unique.sort((a, b) => a.length - b.length);
  const kept: string[] = [];
  for (const candidate of unique) {
    const candKey = pathKey(candidate);
    const hasSelectedAncestor = kept.some((ancestor) => {
      const ancKey = pathKey(ancestor);
      const prefix = ancKey.endsWith('/') ? ancKey : `${ancKey}/`;
      return candKey.startsWith(prefix);
    });
    if (!hasSelectedAncestor) kept.push(candidate);
  }
  return kept;
}

export function canDropIntoDir(draggedPaths: string[], targetDir: string): boolean {
  const pruned = pruneNestedSelections(draggedPaths);
  if (pruned.length === 0) return false;
  const dest = normalizeExplorerPath(targetDir);
  const destKey = pathKey(dest);

  for (const source of pruned) {
    const srcKey = pathKey(source);
    const srcPrefix = srcKey.endsWith('/') ? srcKey : `${srcKey}/`;
    if (destKey === srcKey || destKey.startsWith(srcPrefix)) {
      return false;
    }
    if (pathKey(parentDirOf(source)) === destKey) {
      return false;
    }
  }
  return true;
}

export function moveDestination(sourcePath: string, targetDir: string): string {
  const cleanDir = normalizeExplorerPath(targetDir).replace(/\/+$/, '');
  return `${cleanDir}/${basenameOf(sourcePath)}`;
}
