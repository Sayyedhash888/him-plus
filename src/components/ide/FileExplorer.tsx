import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Columns2,
  Copy,
  ExternalLink,
  FilePlus,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { FileNode } from '@shared/types';
import { useCoreStore } from '../../store/core';
import { useEditorStore } from '../../store/editor';
import { him, cleanErrorMessage } from '../../lib/bridge';
import { cn, basename, dirname, relativeTo } from '../../lib/utils';
import {
  resolveExplorerCreateDir,
  type SelectedExplorerEntry,
} from '../../lib/explorerTarget';
import {
  canDropIntoDir,
  moveDestination,
  pruneNestedSelections,
  selectRange,
  toggleSelection,
} from '../../lib/explorerSelection';
import { toast } from '../../store/toast';
import { openWorkspace } from '../../lib/actions';
import { Button, ConfirmDialog, IconButton, Modal } from '../ui';
import { FileTypeIcon } from '../FileIcon';

interface TreeDialog {
  kind: 'file' | 'folder' | 'rename';
  baseDir: string;
  oldPath?: string;
  initial: string;
}

interface ContextMenuState {
  x: number;
  y: number;
  node: FileNode | null;
}

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/');
}

const EXPLORER_HIDDEN = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'release',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.npm-cache',
  '.electron-cache',
  '.smoke',
  '.smoke-config',
  '.smoke-workspace',
  'coverage',
]);

export function FileExplorer() {
  const workspace = useCoreStore((state) => state.workspace);
  const git = useCoreStore((state) => state.git);
  const fsRevision = useCoreStore((state) => state.fsRevision);
  const activePath = useEditorStore((state) => state.activePath);
  const openFile = useEditorStore((state) => state.openFile);
  const closeTab = useEditorStore((state) => state.closeTab);
  const closeTabsUnder = useEditorStore((state) => state.closeTabsUnder);
  const updatePath = useEditorStore((state) => state.updatePath);
  const updatePathPrefix = useEditorStore((state) => state.updatePathPrefix);
  const [children, setChildren] = useState<Record<string, FileNode[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [rootError, setRootError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dialog, setDialog] = useState<TreeDialog | null>(null);
  const [dialogName, setDialogName] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<FileNode[] | null>(null);
  const [selectedNode, setSelectedNode] = useState<SelectedExplorerEntry | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [dropTargetDir, setDropTargetDir] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<{ mode: 'copy' | 'cut'; paths: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const expandedRef = useRef(expanded);
  const dragPathsRef = useRef<string[]>([]);
  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);
  const dialogInputRef = useRef<HTMLInputElement>(null);

  const loadDir = useCallback(async (dir: string, isRoot = false) => {
    const normalized = normalizePath(dir);
    setLoading((previous) => new Set(previous).add(normalized));
    try {
      const entries = await him.fs.readDir(normalized);
      const normalizedEntries = entries
        .filter((entry) => !EXPLORER_HIDDEN.has(entry.name))
        .map((entry) => ({
          ...entry,
          path: normalizePath(entry.path),
        }));
      setChildren((previous) => ({ ...previous, [normalized]: normalizedEntries }));
      if (isRoot) setRootError(null);
    } catch (error) {
      if (isRoot) setRootError(cleanErrorMessage(error));
      else toast('error', cleanErrorMessage(error), 'Could not read folder');
    } finally {
      setLoading((previous) => {
        const next = new Set(previous);
        next.delete(normalized);
        return next;
      });
    }
  }, []);

  useEffect(() => {
    setChildren({});
    setExpanded(new Set());
    setRootError(null);
    setContextMenu(null);
    setSelectedNode(null);
    setSelectedPaths([]);
    setAnchorPath(null);
    setDropTargetDir(null);
    setClipboard(null);
    if (workspace) void loadDir(normalizePath(workspace), true);
  }, [workspace, loadDir]);

  useEffect(() => {
    if (!workspace) return;
    const root = normalizePath(workspace);
    void loadDir(root);
    for (const dir of expandedRef.current) {
      void loadDir(dir);
    }
  }, [fsRevision, workspace, loadDir]);

  useEffect(() => {
    if (!dialog) return;
    const timer = window.setTimeout(() => {
      dialogInputRef.current?.focus();
      dialogInputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [dialog]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('resize', close);
    };
  }, [contextMenu]);

  const gitFiles = useMemo(() => {
    const map = new Map<string, string>();
    for (const file of git?.files || []) {
      map.set(normalizePath(file.path).toLowerCase(), file.letter);
    }
    return map;
  }, [git]);

  const changedDirs = useMemo(() => {
    const set = new Set<string>();
    for (const file of git?.files || []) {
      const parts = normalizePath(file.path).split('/');
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join('/').toLowerCase());
      }
    }
    return set;
  }, [git]);

  const visibleNodes = useMemo(() => {
    if (!workspace) return [] as FileNode[];
    const list: FileNode[] = [];
    const walk = (dir: string) => {
      const entries = children[dir];
      if (!entries) return;
      for (const entry of entries) {
        const norm = normalizePath(entry.path);
        list.push({ ...entry, path: norm });
        if (entry.isDirectory && expanded.has(norm)) walk(norm);
      }
    };
    walk(normalizePath(workspace));
    return list;
  }, [workspace, children, expanded]);

  const visiblePaths = useMemo(() => visibleNodes.map((node) => node.path), [visibleNodes]);

  const nodeByPath = useMemo(() => {
    const map = new Map<string, FileNode>();
    for (const node of visibleNodes) {
      map.set(node.path.toLowerCase(), node);
    }
    return map;
  }, [visibleNodes]);

  const selectedPathSet = useMemo(
    () => new Set(selectedPaths.map((item) => item.toLowerCase())),
    [selectedPaths],
  );

  const cutPathSet = useMemo(
    () => new Set(clipboard?.mode === 'cut' ? clipboard.paths.map((item) => item.toLowerCase()) : []),
    [clipboard],
  );

  const toggleFolder = (node: FileNode) => {
    const key = normalizePath(node.path);
    const next = new Set(expanded);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
      if (!children[key]) void loadDir(key);
    }
    setExpanded(next);
  };

  const openDialog = (kind: TreeDialog['kind'], baseDir: string, initial = '', oldPath?: string) => {
    setDialog({ kind, baseDir, initial, oldPath });
    setDialogName(initial);
    setDialogError(null);
    setContextMenu(null);
  };

  const requested = useCoreStore(state => state.newFileRequested);
  useEffect(() => {
    if (!requested) return;
    useCoreStore.getState().requestNewFile(false);
    if (workspace) openDialog('file', workspace);
  }, [requested, workspace]);

  const submitDialog = async () => {
    if (!dialog) return;
    const name = dialogName.trim();
    if (!name) return;
    if (name === '.' || name === '..' || /[\\/]/.test(name)) {
      setDialogError('Use a simple name without slashes.');
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      if (dialog.kind === 'rename' && dialog.oldPath) {
        const target = `${normalizePath(dialog.baseDir).replace(/\/+$/, '')}/${name}`;
        if (target !== dialog.oldPath) {
          await him.fs.rename(dialog.oldPath, target);
          updatePath(dialog.oldPath, normalizePath(target));
          setSelectedNode((prev) => {
            if (!prev) return prev;
            const oldNorm = normalizePath(dialog.oldPath!).toLowerCase();
            if (normalizePath(prev.path).toLowerCase() === oldNorm) {
              return { ...prev, path: normalizePath(target) };
            }
            return prev;
          });
          toast('success', `Renamed to ${name}.`, 'File renamed');
        }
      } else {
        const base = normalizePath(dialog.baseDir).replace(/\/+$/, '');
        const target = `${base}/${name}`;
        await him.fs.create(target, dialog.kind === 'folder' ? 'directory' : 'file');
        const normalizedTarget = normalizePath(target);
        if (workspace && base.toLowerCase() !== normalizePath(workspace).replace(/\/+$/, '').toLowerCase()) {
          setExpanded((previous) => {
            const next = new Set(previous);
            next.add(base);
            return next;
          });
        }
        setSelectedNode({ path: normalizedTarget, isDirectory: dialog.kind === 'folder' });
        setSelectedPaths([normalizedTarget]);
        setAnchorPath(normalizedTarget);
        if (dialog.kind === 'file') void openFile(normalizedTarget);
        toast('success', `${name} created.`, dialog.kind === 'folder' ? 'Folder' : 'File');
      }
      await loadDir(dialog.baseDir);
      useCoreStore.getState().bumpFs();
      void useCoreStore.getState().refreshWorkspaceFiles();
      void useCoreStore.getState().refreshGit();
      setDialog(null);
    } catch (error) {
      setDialogError(cleanErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTargets || deleteTargets.length === 0) return;
    const targets = deleteTargets;
    setDeleteTargets(null);
    let trashed = 0;
    for (const target of targets) {
      try {
        await him.fs.trash(target.path);
        trashed += 1;
        if (target.isDirectory) closeTabsUnder(target.path);
        else closeTab(target.path);
      } catch (error) {
        toast('error', cleanErrorMessage(error), `Delete failed (${target.name})`);
      }
    }
    if (trashed > 0) {
      const deletedPrefixes = targets.map((t) => normalizePath(t.path).replace(/\/+$/, '').toLowerCase());
      const isUnderDeleted = (p: string) => {
        const lower = normalizePath(p).replace(/\/+$/, '').toLowerCase();
        return deletedPrefixes.some((del) => lower === del || lower.startsWith(`${del}/`));
      };
      setSelectedNode((prev) => (prev && isUnderDeleted(prev.path) ? null : prev));
      setSelectedPaths((prev) => prev.filter((p) => !isUnderDeleted(p)));
      useCoreStore.getState().bumpFs();
      void useCoreStore.getState().refreshWorkspaceFiles();
      void useCoreStore.getState().refreshGit();
      toast(
        'success',
        trashed === 1 ? `${targets[0].name} moved to the recycle bin.` : `${trashed} items moved to the recycle bin.`,
        'Deleted',
      );
    }
  };

  const copyRelative = (nodes: FileNode[]) => {
    if (!workspace || nodes.length === 0) return;
    const text = nodes.map((node) => relativeTo(workspace, node.path)).join('\n');
    void him.clipboard.writeText(text).catch(() => navigator.clipboard.writeText(text));
    toast('success', nodes.length === 1 ? 'Relative path copied.' : `${nodes.length} paths copied.`);
  };

  const copyToClipboard = (mode: 'copy' | 'cut', paths: string[]) => {
    const pruned = pruneNestedSelections(paths.map((p) => normalizePath(p)));
    if (pruned.length === 0) return;
    setClipboard({ mode, paths: pruned });
    toast(
      'info',
      pruned.length === 1
        ? `${mode === 'cut' ? 'Cut' : 'Copied'} ${basename(pruned[0])}.`
        : `${mode === 'cut' ? 'Cut' : 'Copied'} ${pruned.length} items.`,
    );
  };

  const pasteIntoDir = async (targetDir: string) => {
    if (!workspace || !clipboard || clipboard.paths.length === 0) return;
    const cleanTarget = normalizePath(targetDir).replace(/\/+$/, '');
    const sources = pruneNestedSelections(clipboard.paths);
    if (clipboard.mode === 'cut' && !canDropIntoDir(sources, cleanTarget)) {
      toast('error', 'Cannot move a folder into itself.', 'Paste');
      return;
    }
    let pasted = 0;
    const pastedPaths: string[] = [];
    for (const src of sources) {
      try {
        if (clipboard.mode === 'cut') {
          const dest = moveDestination(src, cleanTarget);
          if (dest.toLowerCase() === src.toLowerCase()) continue;
          await him.fs.rename(src, dest);
          updatePathPrefix(src, dest);
          pasted += 1;
          pastedPaths.push(dest);
        } else {
          const dest = normalizePath(await him.fs.copy(src, cleanTarget));
          pasted += 1;
          pastedPaths.push(dest);
        }
      } catch (error) {
        toast('error', cleanErrorMessage(error), `Could not paste ${basename(src)}`);
      }
    }
    if (pasted > 0) {
      if (clipboard.mode === 'cut') {
        setClipboard(null);
      }
      const rootNorm = normalizePath(workspace).replace(/\/+$/, '').toLowerCase();
      if (cleanTarget.toLowerCase() !== rootNorm) {
        setExpanded((prev) => new Set(prev).add(cleanTarget));
      }
      await loadDir(cleanTarget);
      setSelectedPaths(pastedPaths);
      if (pastedPaths.length === 1) {
        const srcNode = nodeByPath.get(sources[0].toLowerCase());
        setSelectedNode({ path: pastedPaths[0], isDirectory: Boolean(srcNode?.isDirectory) });
      }
      useCoreStore.getState().bumpFs();
      void useCoreStore.getState().refreshWorkspaceFiles();
      void useCoreStore.getState().refreshGit();
      toast('success', pasted === 1 ? `Pasted ${basename(pastedPaths[0])}.` : `Pasted ${pasted} items.`);
    }
  };

  const handleMoveIntoDir = async (targetDir: string) => {
    const sources = pruneNestedSelections(dragPathsRef.current);
    dragPathsRef.current = [];
    setDropTargetDir(null);
    if (!workspace || !canDropIntoDir(sources, targetDir)) return;
    const cleanTarget = normalizePath(targetDir).replace(/\/+$/, '');
    let moved = 0;
    const movedPaths: string[] = [];
    for (const src of sources) {
      const dest = moveDestination(src, cleanTarget);
      if (dest.toLowerCase() === src.toLowerCase()) continue;
      try {
        await him.fs.rename(src, dest);
        updatePathPrefix(src, dest);
        moved += 1;
        movedPaths.push(dest);
      } catch (error) {
        toast('error', cleanErrorMessage(error), `Could not move ${basename(src)}`);
      }
    }
    if (moved > 0) {
      const rootNorm = normalizePath(workspace).replace(/\/+$/, '').toLowerCase();
      if (cleanTarget.toLowerCase() !== rootNorm) {
        setExpanded((prev) => new Set(prev).add(cleanTarget));
      }
      setSelectedPaths(movedPaths);
      if (movedPaths.length === 1) {
        setSelectedNode({ path: movedPaths[0], isDirectory: Boolean(nodeByPath.get(sources[0].toLowerCase())?.isDirectory) });
      }
      useCoreStore.getState().bumpFs();
      void useCoreStore.getState().refreshWorkspaceFiles();
      void useCoreStore.getState().refreshGit();
      toast('success', moved === 1 ? `Moved ${basename(movedPaths[0])}.` : `Moved ${moved} items.`);
    }
  };

  const handleDragOverDir = (event: React.DragEvent, targetDir: string) => {
    if (!canDropIntoDir(dragPathsRef.current, targetDir)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    const norm = normalizePath(targetDir);
    if (dropTargetDir !== norm) setDropTargetDir(norm);
  };

  const renderNodes = (dir: string, depth: number): ReactNode => {
    const entries = children[dir];
    if (!entries) {
      if (loading.has(dir)) {
        return (
          <div className="space-y-1 px-2 py-1">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-5 animate-pulse rounded bg-ink-800/70"
                style={{ marginLeft: depth * 10, width: `${70 - row * 6}%` }}
              />
            ))}
          </div>
        );
      }
      return null;
    }
    if (entries.length === 0) {
      return (
        <div
          className="px-2 py-1.5 text-[11px] italic text-mist-ghost"
          style={{ paddingLeft: 12 + depth * 12 }}
        >
          empty folder
        </div>
      );
    }
    return entries.map((node) => {
      const normalized = normalizePath(node.path);
      const isOpen = expanded.has(normalized);
      const relative = workspace ? normalizePath(relativeTo(workspace, normalized)) : node.name;
      const gitLetter = gitFiles.get(relative.toLowerCase());
      const isActive = Boolean(
        activePath &&
          activePath.replaceAll('\\', '/').toLowerCase() === normalized.toLowerCase(),
      );
      const isSelected = Boolean(
        selectedPathSet.has(normalized.toLowerCase()) ||
          (selectedNode &&
            selectedNode.path.replaceAll('\\', '/').toLowerCase() === normalized.toLowerCase()),
      );
      const isCut = cutPathSet.has(normalized.toLowerCase());
      const dropDir = node.isDirectory ? normalized : dirname(normalized);
      const isDropTarget =
        node.isDirectory &&
        dropTargetDir !== null &&
        dropTargetDir.toLowerCase() === normalized.toLowerCase();
      const hasChangedChildren =
        node.isDirectory && changedDirs.has(relative.toLowerCase());
      return (
        <div key={normalized}>
          <div
            role="button"
            tabIndex={0}
            draggable
            onDragStart={(event) => {
              const paths = selectedPathSet.has(normalized.toLowerCase())
                ? pruneNestedSelections(selectedPaths)
                : [normalized];
              dragPathsRef.current = paths;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', paths.join('\n'));
            }}
            onDragEnd={() => {
              dragPathsRef.current = [];
              setDropTargetDir(null);
            }}
            onDragOver={(event) => handleDragOverDir(event, dropDir)}
            onDragLeave={() => {
              if (dropTargetDir && dropTargetDir.toLowerCase() === dropDir.toLowerCase()) {
                setDropTargetDir(null);
              }
            }}
            onDrop={(event) => void handleDropIntoDir(event, dropDir)}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey) {
                const next = toggleSelection(selectedPaths, normalized);
                setSelectedPaths(next);
                setAnchorPath(normalized);
                setSelectedNode(
                  next.length > 0 ? { path: normalized, isDirectory: node.isDirectory } : null,
                );
                return;
              }
              if (event.shiftKey) {
                const next = selectRange(visiblePaths, anchorPath, normalized);
                setSelectedPaths(next);
                setSelectedNode({ path: normalized, isDirectory: node.isDirectory });
                return;
              }
              setSelectedPaths([normalized]);
              setAnchorPath(normalized);
              setSelectedNode({ path: normalized, isDirectory: node.isDirectory });
              if (node.isDirectory) toggleFolder(node);
              else void openFile(normalized);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                setSelectedPaths([normalized]);
                setAnchorPath(normalized);
                setSelectedNode({ path: normalized, isDirectory: node.isDirectory });
                if (node.isDirectory) toggleFolder(node);
                else void openFile(normalized);
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!selectedPathSet.has(normalized.toLowerCase())) {
                setSelectedPaths([normalized]);
                setAnchorPath(normalized);
              }
              setSelectedNode({ path: normalized, isDirectory: node.isDirectory });
              setContextMenu({
                x: Math.min(event.clientX, window.innerWidth - 210),
                y: Math.min(event.clientY, window.innerHeight - 320),
                node,
              });
            }}
            title={relative}
            className={cn(
              'group flex h-7 cursor-pointer select-none items-center gap-1 pr-2 text-[13px] outline-none transition-colors',
              isCut && 'opacity-50',
              isDropTarget
                ? 'bg-accent/20 text-mist-bright ring-1 ring-inset ring-accent/60'
                : isActive
                  ? 'bg-accent/[0.08] text-mist-bright'
                  : isSelected
                    ? 'bg-ink-800/85 text-mist-bright'
                    : 'text-mist-dim hover:bg-ink-800/70 hover:text-mist',
            )}
            style={{ paddingLeft: 7 + depth * 12 }}
          >
            {node.isDirectory ? (
              <ChevronRight
                size={9}
                className={cn(
                  'shrink-0 text-mist-ghost transition-transform',
                  isOpen && 'rotate-90',
                )}
              />
            ) : (
              <span className="w-[9px] shrink-0" />
            )}
            <FileTypeIcon
              name={node.name}
              isDirectory={node.isDirectory}
              expanded={isOpen}
              size={13}
            />
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            {hasChangedChildren && !gitLetter && (
              <span className="h-1 w-1 shrink-0 rounded-full bg-sand/60" />
            )}
            {gitLetter && (
              <span
                className={cn(
                  'shrink-0 font-mono text-[11px]',
                  gitLetter === 'M'
                    ? 'text-sand'
                    : gitLetter === 'D'
                      ? 'text-coral'
                      : gitLetter === 'A' || gitLetter === 'U'
                        ? 'text-mint'
                        : gitLetter === 'R'
                          ? 'text-azure'
                          : 'text-mist-faint',
                )}
              >
                {gitLetter}
              </span>
            )}
          </div>
          {node.isDirectory && isOpen && (
            <div>{renderNodes(normalized, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  const createBaseDir = workspace ? resolveExplorerCreateDir(workspace, selectedNode) : null;
  const createTargetLabel =
    workspace && createBaseDir
      ? relativeTo(workspace, createBaseDir) === normalizePath(createBaseDir)
        ? basename(workspace)
        : relativeTo(workspace, createBaseDir)
      : '';

  const headerActions = (
    <div className="flex items-center gap-0.5">
      <IconButton
        label={createTargetLabel ? `New file in ${createTargetLabel}` : 'New file'}
        size="xs"
        disabled={!workspace}
        onClick={() => createBaseDir && openDialog('file', createBaseDir)}
      >
        <FilePlus size={12} />
      </IconButton>
      <IconButton
        label={createTargetLabel ? `New folder in ${createTargetLabel}` : 'New folder'}
        size="xs"
        disabled={!workspace}
        onClick={() => createBaseDir && openDialog('folder', createBaseDir)}
      >
        <FolderPlus size={12} />
      </IconButton>
      <IconButton
        label="Refresh explorer"
        size="xs"
        disabled={!workspace}
        onClick={() => {
          useCoreStore.getState().bumpFs();
          void useCoreStore.getState().refreshGit();
        }}
      >
        <RefreshCw size={11} />
      </IconButton>
      <IconButton
        label="Collapse folders"
        size="xs"
        disabled={!workspace}
        onClick={() => setExpanded(new Set())}
      >
        <ChevronUp size={12} />
      </IconButton>
    </div>
  );

  const isRootDropTarget = Boolean(
    workspace &&
      dropTargetDir &&
      dropTargetDir.replace(/\/+$/, '').toLowerCase() ===
        normalizePath(workspace).replace(/\/+$/, '').toLowerCase(),
  );

  const selectedNodesForAction = useMemo(() => {
    const pruned = pruneNestedSelections(selectedPaths);
    return pruned
      .map((p) => nodeByPath.get(p.toLowerCase()))
      .filter((n): n is FileNode => Boolean(n));
  }, [selectedPaths, nodeByPath]);

  const handleDropIntoDir = async (event: React.DragEvent, targetDir: string) => {
    event.preventDefault();
    event.stopPropagation();
    await handleMoveIntoDir(targetDir);
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-ink-850/45 outline-none"
      tabIndex={0}
      onKeyDown={(event) => {
        if (dialog) return;
        const mod = event.ctrlKey || event.metaKey;
        if (event.key === 'Escape') {
          if (clipboard) setClipboard(null);
          else {
            setSelectedPaths([]);
            setSelectedNode(null);
          }
        } else if (event.key === 'Delete' && selectedNodesForAction.length > 0) {
          event.preventDefault();
          setDeleteTargets(selectedNodesForAction);
        } else if (mod && event.key.toLowerCase() === 'c' && selectedNodesForAction.length > 0) {
          event.preventDefault();
          copyToClipboard(
            'copy',
            selectedNodesForAction.map((n) => n.path),
          );
        } else if (mod && event.key.toLowerCase() === 'x' && selectedNodesForAction.length > 0) {
          event.preventDefault();
          copyToClipboard(
            'cut',
            selectedNodesForAction.map((n) => n.path),
          );
        } else if (mod && event.key.toLowerCase() === 'v' && workspace && clipboard) {
          event.preventDefault();
          const target = resolveExplorerCreateDir(workspace, selectedNode);
          void pasteIntoDir(target);
        }
      }}
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-2.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mist-faint">
            Explorer
          </span>
          {selectedPaths.length > 1 && (
            <span className="rounded bg-accent/15 px-1.5 py-px font-mono text-[11px] text-accent-soft">
              {selectedPaths.length}
            </span>
          )}
        </div>
        {headerActions}
      </div>
      {workspace && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setSelectedNode(null);
            setSelectedPaths([]);
            setAnchorPath(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              setSelectedNode(null);
              setSelectedPaths([]);
            }
          }}
          onDragOver={(event) => handleDragOverDir(event, normalizePath(workspace))}
          onDrop={(event) => void handleDropIntoDir(event, normalizePath(workspace))}
          className={cn(
            'flex h-7 shrink-0 cursor-default items-center gap-1.5 border-b border-line/70 px-2.5 text-[11px] text-mist-faint hover:text-mist',
            isRootDropTarget && 'bg-accent/20 text-mist-bright ring-1 ring-inset ring-accent/60',
          )}
          title="Select workspace root (or drop files here to move to root)"
        >
          <ChevronDown size={9} className="text-mist-ghost" />
          <FolderOpen size={10} className="text-accent-dim" />
          <span className="min-w-0 flex-1 truncate font-medium uppercase tracking-[0.06em]">
            {basename(workspace)}
          </span>

        </div>
      )}
      <div
        className={cn(
          'thin-scrollbar min-h-0 flex-1 overflow-y-auto py-1',
          isRootDropTarget && 'bg-accent/[0.04]',
        )}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setSelectedNode(null);
            setSelectedPaths([]);
            setAnchorPath(null);
          }
        }}
        onDragOver={(event) => workspace && handleDragOverDir(event, normalizePath(workspace))}
        onDrop={(event) => workspace && void handleDropIntoDir(event, normalizePath(workspace))}
        onContextMenu={(event) => {
          if (!workspace) return;
          event.preventDefault();
          setSelectedNode(null);
          setSelectedPaths([]);
          setContextMenu({
            x: Math.min(event.clientX, window.innerWidth - 210),
            y: Math.min(event.clientY, window.innerHeight - 260),
            node: null,
          });
        }}
      >
        {!workspace ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-ink-850 text-mist-faint">
              <FolderOpen size={16} />
            </div>
            <div className="text-[12px] font-medium text-mist">No folder open</div>
            <p className="mt-1 text-[11px] leading-relaxed text-mist-faint">
              Your files and folders will appear here.
            </p>
            <Button
              size="sm"
              variant="accent"
              className="mt-3"
              icon={<FolderOpen size={11} />}
              onClick={() => void openWorkspace()}
            >
              Open folder
            </Button>
          </div>
        ) : rootError ? (
          <div className="px-3 py-4">
            <p className="text-[12px] leading-relaxed text-coral-soft">{rootError}</p>
            <Button
              size="xs"
              variant="ghost"
              className="mt-2"
              onClick={() => workspace && void loadDir(normalizePath(workspace), true)}
            >
              Retry
            </Button>
          </div>
        ) : (
          <div className="pb-4">{renderNodes(normalizePath(workspace), 0)}</div>
        )}
      </div>

      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-[90]"
            onMouseDown={() => setContextMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            className="fixed z-[95] w-[198px] animate-slide-down overflow-hidden rounded-md border border-line-strong bg-ink-800 p-1 shadow-panel"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <ContextItem
              icon={<FilePlus size={11} />}
              label="New file"
              onClick={() => {
                if (!workspace) return;
                const base =
                  contextMenu.node?.isDirectory
                    ? contextMenu.node.path
                    : contextMenu.node
                      ? dirname(contextMenu.node.path)
                      : normalizePath(workspace);
                openDialog('file', base);
              }}
            />
            <ContextItem
              icon={<FolderPlus size={11} />}
              label="New folder"
              onClick={() => {
                if (!workspace) return;
                const base =
                  contextMenu.node?.isDirectory
                    ? contextMenu.node.path
                    : contextMenu.node
                      ? dirname(contextMenu.node.path)
                      : normalizePath(workspace);
                openDialog('folder', base);
              }}
            />
            {!contextMenu.node && (
              <>
                <div className="my-1 h-px bg-line" />
                <ContextItem
                  icon={<ClipboardPaste size={11} />}
                  label={clipboard ? `Paste (${clipboard.paths.length})` : 'Paste'}
                  shortcut="Ctrl+V"
                  disabled={!clipboard}
                  onClick={() => {
                    if (!workspace || !clipboard) return;
                    setContextMenu(null);
                    void pasteIntoDir(normalizePath(workspace));
                  }}
                />
              </>
            )}
            {contextMenu.node && (
              <>
                <div className="my-1 h-px bg-line" />
                <ContextItem
                  icon={<Scissors size={11} />}
                  label={selectedNodesForAction.length > 1 ? `Cut (${selectedNodesForAction.length})` : 'Cut'}
                  shortcut="Ctrl+X"
                  onClick={() => {
                    const targets =
                      selectedNodesForAction.length > 1
                        ? selectedNodesForAction.map((n) => n.path)
                        : [contextMenu.node!.path];
                    copyToClipboard('cut', targets);
                    setContextMenu(null);
                  }}
                />
                <ContextItem
                  icon={<Copy size={11} />}
                  label={selectedNodesForAction.length > 1 ? `Copy (${selectedNodesForAction.length})` : 'Copy'}
                  shortcut="Ctrl+C"
                  onClick={() => {
                    const targets =
                      selectedNodesForAction.length > 1
                        ? selectedNodesForAction.map((n) => n.path)
                        : [contextMenu.node!.path];
                    copyToClipboard('copy', targets);
                    setContextMenu(null);
                  }}
                />
                <ContextItem
                  icon={<ClipboardPaste size={11} />}
                  label={clipboard ? `Paste (${clipboard.paths.length})` : 'Paste'}
                  shortcut="Ctrl+V"
                  disabled={!clipboard}
                  onClick={() => {
                    if (!workspace || !clipboard) return;
                    const base = contextMenu.node!.isDirectory
                      ? contextMenu.node!.path
                      : dirname(contextMenu.node!.path);
                    setContextMenu(null);
                    void pasteIntoDir(base);
                  }}
                />
                {selectedNodesForAction.length <= 1 ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    {!contextMenu.node.isDirectory && (
                      <ContextItem
                        icon={<Columns2 size={11} />}
                        label="Open to the side"
                        onClick={() => {
                          const node = contextMenu.node!;
                          setContextMenu(null);
                          void openFile(normalizePath(node.path), { side: true });
                        }}
                      />
                    )}
                    <ContextItem
                      icon={<FilePlus size={11} />}
                      label="Rename"
                      onClick={() => {
                        const node = contextMenu.node!;
                        openDialog('rename', dirname(node.path), node.name, node.path);
                      }}
                    />
                    <ContextItem
                      icon={<Copy size={11} />}
                      label="Copy relative path"
                      onClick={() => {
                        copyRelative([contextMenu.node!]);
                        setContextMenu(null);
                      }}
                    />
                    <ContextItem
                      icon={<ExternalLink size={11} />}
                      label="Reveal in file explorer"
                      onClick={() => {
                        him.app.showItemInFolder(contextMenu.node!.path);
                        setContextMenu(null);
                      }}
                    />
                    <div className="my-1 h-px bg-line" />
                    <ContextItem
                      icon={<Trash2 size={11} />}
                      label="Move to recycle bin"
                      danger
                      onClick={() => {
                        const node = contextMenu.node!;
                        setDeleteTargets([node]);
                        setContextMenu(null);
                      }}
                    />
                  </>
                ) : (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <ContextItem
                      icon={<Copy size={11} />}
                      label={`Copy ${selectedNodesForAction.length} relative paths`}
                      onClick={() => {
                        copyRelative(selectedNodesForAction);
                        setContextMenu(null);
                      }}
                    />
                    <div className="my-1 h-px bg-line" />
                    <ContextItem
                      icon={<Trash2 size={11} />}
                      label={`Move ${selectedNodesForAction.length} items to recycle bin`}
                      danger
                      onClick={() => {
                        setDeleteTargets(selectedNodesForAction);
                        setContextMenu(null);
                      }}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}

      <Modal open={Boolean(dialog)} onClose={() => setDialog(null)} className="max-w-[420px]">
        <div className="p-5">
          <h3 className="text-[13px] font-semibold text-mist-bright">
            {dialog?.kind === 'rename'
              ? 'Rename entry'
              : dialog?.kind === 'folder'
                ? 'New folder'
                : 'New file'}
          </h3>
          <p className="mt-1 text-[11px] text-mist-faint">
            In {dialog ? relativeTo(workspace || '', dialog.baseDir) || dialog.baseDir : ''}
          </p>
          <input
            ref={dialogInputRef}
            value={dialogName}
            onChange={(event) => {
              setDialogName(event.target.value);
              setDialogError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitDialog();
              }
            }}
            aria-label={dialog?.kind === 'folder' ? 'Folder name' : 'File name'}
            placeholder={dialog?.kind === 'folder' ? 'components' : 'Example: hello.py'}
            spellCheck={false}
            className="him-input mt-3 h-8 font-mono text-[12px]"
          />
          {dialog?.kind === 'file' && (
            <p className="mt-2 text-xs text-mist-dim">Include an extension, such as .py for Python or .txt for plain text.</p>
          )}
          {dialogError && <p className="mt-1.5 text-[12px] text-coral-soft">{dialogError}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={busy}
              disabled={!dialogName.trim()}
              onClick={() => void submitDialog()}
            >
              {dialog?.kind === 'rename' ? 'Rename' : 'Create'}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTargets && deleteTargets.length > 0)}
        title="Move to recycle bin?"
        message={
          deleteTargets && deleteTargets.length === 1
            ? `${deleteTargets[0].name} will be moved to the operating system recycle bin. Open editor tabs under it will close.`
            : deleteTargets && deleteTargets.length > 1
              ? `${deleteTargets.length} selected items will be moved to the operating system recycle bin. Open editor tabs under them will close.`
              : ''
        }
        confirmLabel="Move to recycle bin"
        danger
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleteTargets(null)}
      />
    </div>
  );
}

function ContextItem({
  icon,
  label,
  shortcut,
  danger,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] transition-colors',
        disabled
          ? 'cursor-default text-mist-ghost opacity-45'
          : danger
            ? 'text-coral-soft hover:bg-coral-deep/40'
            : 'text-mist-dim hover:bg-ink-750 hover:text-mist-bright',
      )}
    >
      <span className={danger && !disabled ? 'text-coral/80' : 'text-mist-ghost'}>{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {shortcut && <span className="font-mono text-[11px] text-mist-ghost">{shortcut}</span>}
    </button>
  );
}
