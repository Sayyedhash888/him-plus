import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { DiffEditor } from '@monaco-editor/react';
import {
  CircleHelp, FilePlus2, Search, ListFilter, Save,
  ChevronDown,
  ChevronRight,
  Columns2,
  Eye,
  FileCode2,
  FolderOpen,
  Gamepad2,
  MessageSquare,
  PanelBottom,
  Play,
  ScrollText,
  Sparkles,
  SquareTerminal,
  X,
} from 'lucide-react';
import type * as Monaco from 'monaco-editor';
import type { GameProjectInfo } from '@shared/types';
import { useCoreStore } from '../../store/core';
import { useConfigStore } from '../../store/config';
import { useEditorStore, activeTabFrom, splitTabFrom } from '../../store/editor';
import { useSessionStore } from '../../store/sessions';
import { attachCppAbbrev, monaco } from '../../lib/monaco-setup';
import { registerActiveEditor } from '../../lib/editorBridge';
import {
  cn,
  languageForPath,
  relativeTo,
} from '../../lib/utils';
import { Button, Kbd, Modal, Spinner } from '../ui';
import { FileTypeIcon } from '../FileIcon';
import { BrandMark } from '../Brand';
import { InlineCtrlK, type InlineSession } from './InlineCtrlK';
import { AudioViewer } from './AudioViewer';
import { BinaryViewer } from './BinaryViewer';
import { ImageViewer } from './ImageViewer';
import { MarkdownPreview } from './MarkdownPreview';
import { PdfViewer } from './PdfViewer';
import { NotebookView } from '../notebook/NotebookView';
import { newProjectFile, openWorkspace } from '../../lib/actions';
import { breakpointKey, useDebugStore } from '../../store/debug';
import { useAppTheme } from '../../lib/useTheme';
import { monacoThemeName } from '../../lib/themes';
import { useClickOutside } from '../../lib/hooks';
import { him } from '../../lib/bridge';
import { isRunnableTab } from '../../lib/runCommand';
import { resolveTabRunCommand } from '../../lib/runTab';
import { useOutputStore } from '../../store/output';
import { toast } from '../../store/toast';

function modelUri(path: string): string {
  return monaco.Uri.file(path).toString();
}

export function EditorArea({ active }: { active: boolean }) {
  const tabs = useEditorStore((state) => state.tabs);
  const activeTab = useEditorStore((state) => activeTabFrom(state));
  const splitTab = useEditorStore((state) => splitTabFrom(state));
  const activeGroup = useEditorStore((state) => state.activeGroup);
  const setActiveGroup = useEditorStore((state) => state.setActiveGroup);
  const openSplit = useEditorStore((state) => state.openSplit);
  const closeSplit = useEditorStore((state) => state.closeSplit);
  const reveal = useEditorStore((state) => state.reveal);
  const clearReveal = useEditorStore((state) => state.clearReveal);
  const setActive = useEditorStore((state) => state.setActive);
  const closeTab = useEditorStore((state) => state.closeTab);
  const updateContent = useEditorStore((state) => state.updateContent);
  const setCursor = useEditorStore((state) => state.setCursor);
  const setMonacoProblems = useEditorStore((state) => state.setMonacoProblems);
  const compilerProblems = useEditorStore((state) => state.compilerProblems);
  const save = useEditorStore((state) => state.save);
  const sidebarOpen = useEditorStore((state) => state.sidebarOpen);
  const aiPanelOpen = useEditorStore((state) => state.aiPanelOpen);
  const toggleAiPanel = useEditorStore((state) => state.toggleAiPanel);
  const bottomOpen = useEditorStore((state) => state.bottomOpen);
  const setBottomOpen = useEditorStore((state) => state.setBottomOpen);
  const requestTerminalCommand = useEditorStore((state) => state.requestTerminalCommand);
  const workspace = useCoreStore((state) => state.workspace);
  const fsRevision = useCoreStore((state) => state.fsRevision);
  const minimap = useConfigStore((state) => state.config?.prefs.minimap !== false);
  const disableAgentMode = useConfigStore(
    (state) => state.config?.prefs.disableAgentMode === true,
  );
  const appTheme = useAppTheme();
  const activeSession = useSessionStore((state) =>
    state.sessions.find((session) => session.id === state.activeId) || null,
  );
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);

  const lastEmittedContentRef = useRef<string | null>(null);
  const activeTabPathRef = useRef<string | null>(null);
  const splitTabPathRef = useRef<string | null>(null);
  activeTabPathRef.current = activeTab?.path ?? null;
  splitTabPathRef.current = splitTab?.path ?? null;
  const [inlineSession, setInlineSession] = useState<InlineSession | null>(null);
  const [pendingClose, setPendingClose] = useState<string | null>(null);
  const [savingClose, setSavingClose] = useState(false);
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  const [markdownPreview, setMarkdownPreview] = useState(false);
  const [gameProject, setGameProject] = useState<GameProjectInfo | null>(null);
  const openInlineRef = useRef<() => void>(() => {});
  const runMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(runMenuRef, () => setRunMenuOpen(false), runMenuOpen);

  const updateProblems = useCallback(() => {
    const pathByUri = new Map<string, string>();
    for (const tab of useEditorStore.getState().tabs) {
      pathByUri.set(modelUri(tab.path), tab.path);
    }
    const problems: ReturnType<typeof useEditorStore.getState>['problems'] = [];
    for (const model of monaco.editor.getModels()) {
      const path = pathByUri.get(model.uri.toString());
      if (!path) continue;
      for (const marker of monaco.editor.getModelMarkers({ resource: model.uri })) {
        if (marker.owner === 'compiler') continue;
        problems.push({
          path,
          line: marker.startLineNumber,
          column: marker.startColumn,
          message: marker.message,
          severity: marker.severity === monaco.MarkerSeverity.Error ? 1 : marker.severity === monaco.MarkerSeverity.Warning ? 2 : 3,
          source: marker.source,
        });
      }
    }
    problems.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
    setMonacoProblems(problems);
  }, [setMonacoProblems]);

  useEffect(() => {
    const disposable = monaco.editor.onDidChangeMarkers(() => updateProblems());
    updateProblems();
    return () => disposable.dispose();
  }, [updateProblems]);

  useEffect(() => {
    const timer = window.setTimeout(updateProblems, 350);
    return () => window.clearTimeout(timer);
  }, [activeTab?.path, tabs.length, updateProblems]);

  useEffect(() => {
    for (const model of monaco.editor.getModels()) {
      const tab = useEditorStore
        .getState()
        .tabs.find((item) => modelUri(item.path) === model.uri.toString());
      if (!tab) continue;
      const key = tab.path.replaceAll('\\', '/').toLowerCase();
      const list = compilerProblems[key] || [];
      monaco.editor.setModelMarkers(
        model,
        'compiler',
        list.map((problem) => {
          const lineCount = model.getLineCount();
          const line = Math.max(1, Math.min(lineCount, problem.line));
          const maxCol = model.getLineMaxColumn(line);
          const col = Math.max(1, Math.min(maxCol, problem.column));
          return {
            startLineNumber: line,
            startColumn: col,
            endLineNumber: line,
            endColumn: Math.max(col + 1, maxCol),
            message: problem.message,
            severity:
              problem.severity === 1
                ? monaco.MarkerSeverity.Error
                : problem.severity === 2
                  ? monaco.MarkerSeverity.Warning
                  : monaco.MarkerSeverity.Info,
            source: problem.source || 'compiler',
          };
        }),
      );
    }
  }, [compilerProblems, activeTab?.path, tabs.length]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => editorRef.current?.layout(), 40);
    return () => window.clearTimeout(timer);
  }, [active, aiPanelOpen, sidebarOpen, bottomOpen, splitTab?.path]);

  useEffect(() => {
    if (!workspace) {
      setGameProject(null);
      return;
    }
    let cancelled = false;
    void him.gamedev
      .detect(workspace, activeTab?.path)
      .then((info) => {
        if (!cancelled) setGameProject(info);
      })
      .catch(() => {
        if (!cancelled) setGameProject(null);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace, activeTab?.path, fsRevision]);

  useEffect(() => {
    setInlineSession(null);
    setMarkdownPreview(false);
    if (!activeTab) {
      editorRef.current = null;
      registerActiveEditor(null, null);
    } else if (
      activeTab.kind === 'image' ||
      activeTab.kind === 'pdf' ||
      activeTab.kind === 'audio' ||
      activeTab.kind === 'binary' ||
      activeTab.kind === 'notebook' ||
      activeTab.kind === 'diff'
    ) {
      editorRef.current = null;
      registerActiveEditor(null, null);
    } else {
      registerActiveEditor(editorRef.current, activeTab.path);
    }
  }, [activeTab?.path]);

  const splitEditorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const [mountVersion, setMountVersion] = useState(0);
  useEffect(() => {
    const editor = activeGroup === 'split' ? splitEditorRef.current : editorRef.current;
    if (!editor) {
      setCursor(1, 1);
      return;
    }
    let frame = 0;
    const sync = () => {
      const position = editor.getPosition();
      if (position) setCursor(position.lineNumber, position.column);
    };
    sync();
    const subscription = editor.onDidChangeCursorPosition(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    });
    return () => {
      cancelAnimationFrame(frame);
      subscription.dispose();
    };
  }, [activeGroup, activeTab?.path, splitTab?.path, mountVersion, setCursor]);

  useEffect(() => {
    if (!reveal) return;
    const matches = (path?: string) =>
      path && reveal.path.replaceAll('\\', '/').toLowerCase() === path.replaceAll('\\', '/').toLowerCase();
    const useSplit = matches(splitTab?.path) && (activeGroup === 'split' || !matches(activeTab?.path));
    if (!useSplit && !matches(activeTab?.path)) return;
    const editor = useSplit ? splitEditorRef.current : editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    const position = model.validatePosition({ lineNumber: reveal.line, column: reveal.column });
    clearReveal();
    editor.setPosition(position);
    editor.revealPositionInCenter(position, monaco.editor.ScrollType.Immediate);
    editor.focus();
  }, [reveal, activeTab?.path, splitTab?.path, activeGroup, mountVersion, clearReveal]);

  useEffect(() => {
    if (!activeTab) return;
    const element = tabBarRef.current?.querySelector('[data-active="true"]');
    element?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeTab?.path]);

  useEffect(() => {
    return () => {
      registerActiveEditor(null, null);
    };
  }, []);

  // Sync external file content updates (reloadFromDisk, revert, agent writes) without
  // feeding every keystroke back through @monaco-editor/react's controlled `value` prop.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !activeTab || (activeTab.kind && activeTab.kind !== 'text')) return;
    if (lastEmittedContentRef.current === activeTab.content) return;
    const model = editor.getModel();
    if (!model || model.uri.toString() !== modelUri(activeTab.path)) return;
    if (model.getValue() !== activeTab.content) {
      const prevPosition = editor.getPosition();
      editor.executeEdits('external-sync', [
        {
          range: model.getFullModelRange(),
          text: activeTab.content,
          forceMoveMarkers: false,
        },
      ]);
      editor.pushUndoStop();
      if (prevPosition) {
        const lineCount = model.getLineCount();
        const lineNumber = Math.min(prevPosition.lineNumber, lineCount);
        const column = Math.min(prevPosition.column, model.getLineMaxColumn(lineNumber));
        editor.setPosition({ lineNumber, column });
      }
    }
    lastEmittedContentRef.current = activeTab.content;
  }, [activeTab?.path, activeTab?.content]);

  openInlineRef.current = () => {
    const editor = editorRef.current;
    const tab = activeTabFrom(useEditorStore.getState());
    if (!editor || !tab) return;
    const model = editor.getModel();
    if (!model) return;
    const selection = editor.getSelection();
    let original = '';
    let range: Monaco.Range;
    if (!selection || selection.isEmpty()) {
      const position = editor.getPosition() || { lineNumber: 1, column: 1 };
      const line = position.lineNumber;
      const maxColumn = model.getLineMaxColumn(line);
      range = new monaco.Range(line, 1, line, maxColumn);
      original = model.getLineContent(line);
    } else {
      original = model.getValueInRange(selection);
      range = new monaco.Range(
        selection.startLineNumber,
        selection.startColumn,
        selection.endLineNumber,
        selection.endColumn,
      );
    }
    const beforeLines: string[] = [];
    for (let line = Math.max(1, range.startLineNumber - 14); line < range.startLineNumber; line += 1) {
      beforeLines.push(model.getLineContent(line));
    }
    const afterLines: string[] = [];
    for (
      let line = range.endLineNumber + 1;
      line <= Math.min(model.getLineCount(), range.endLineNumber + 14);
      line += 1
    ) {
      afterLines.push(model.getLineContent(line));
    }
    const visible = editor.getScrolledVisiblePosition({
      lineNumber: range.startLineNumber,
      column: range.startColumn,
    });
    const layout = editor.getLayoutInfo();
    const anchor = visible
      ? { top: Math.max(8, visible.top), left: Math.max(8, visible.left), height: visible.height || 18 }
      : { top: 80, left: 80, height: 18 };
    setInlineSession({
      editor,
      range,
      original,
      language: tab.language,
      filePath: workspace ? relativeTo(workspace, tab.path) : tab.path,
      contextBefore: beforeLines.join('\n').slice(-3500),
      contextAfter: afterLines.join('\n').slice(0, 3500),
      anchor,
      containerWidth: layout.width,
      containerHeight: layout.height,
      lineCount: range.endLineNumber - range.startLineNumber + 1,
    });
  };

  const handleMount = useCallback((editor: Monaco.editor.IStandaloneCodeEditor) => {
    editorRef.current = editor;
    setMountVersion(version => version + 1);
    editor.onDidFocusEditorText(() => setActiveGroup('primary'));
    editor.addAction({
      id: 'him.inlineEdit',
      label: 'HIM: Inline edit',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK],
      contextMenuGroupId: '1_modification',
      contextMenuOrder: 0.1,
      run: () => openInlineRef.current(),
    });
    editor.onMouseDown((event) => {
      if (event.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return;
      const line = event.target.position?.lineNumber;
      const tab = activeTabFrom(useEditorStore.getState());
      if (!line || !tab || (tab.kind && tab.kind !== 'text')) return;
      useDebugStore.getState().toggleBreakpoint(tab.path, line);
    });
    attachCppAbbrev(editor);
    registerActiveEditor(editor, activeTabFrom(useEditorStore.getState())?.path || null);
    window.setTimeout(updateProblems, 500);
  }, [setActiveGroup, updateProblems]);

  const handlePrimaryChange = useCallback(
    (value: string | undefined) => {
      const targetPath = activeTabPathRef.current;
      if (!targetPath) return;
      const next = value ?? '';
      lastEmittedContentRef.current = next;
      updateContent(targetPath, next);
    },
    [updateContent],
  );

  const handleSplitChange = useCallback(
    (value: string | undefined) => {
      const targetPath = splitTabPathRef.current;
      if (!targetPath || targetPath === activeTabPathRef.current) return;
      updateContent(targetPath, value ?? '');
    },
    [updateContent],
  );

  const hasSplit = Boolean(splitTab);
  const initialPrimaryContent = useMemo(() => activeTab?.content ?? '', [activeTab?.path]);
  const editorOptions = useMemo<Monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      fontFamily:
        '"JetBrains Mono Variable", "JetBrains Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 14,
      lineHeight: 22,
      fontLigatures: true,
      minimap: {
        enabled: minimap && !hasSplit,
        scale: 1,
        renderCharacters: false,
        maxColumn: 84,
        showSlider: 'mouseover',
      },
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      cursorWidth: 2,
      smoothScrolling: true,
      padding: { top: 10, bottom: 28 },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      renderLineHighlight: 'all',
      renderWhitespace: 'selection',
      bracketPairColorization: {
        enabled: true,
        independentColorPoolPerBracketType: true,
      },
      guides: {
        indentation: true,
        bracketPairs: false,
        highlightActiveIndentation: true,
      },
      stickyScroll: { enabled: false },
      inlineSuggest: { enabled: true },
      wordWrap: 'off',
      tabSize: 2,
      lineNumbersMinChars: 3,
      glyphMargin: true,
      folding: true,
      contextmenu: true,
      fixedOverflowWidgets: true,
      scrollbar: {
        verticalScrollbarSize: 8,
        horizontalScrollbarSize: 8,
        useShadows: false,
      },
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      overviewRulerBorder: false,
      mouseWheelZoom: true,
      formatOnPaste: false,
      tabCompletion: 'on',
      suggest: {
        showWords: true,
      },
    }),
    [minimap, hasSplit],
  );

  const splitSameAsActive = Boolean(activeTab && splitTab && splitTab.path === activeTab.path);
  const splitEditorOptions = useMemo<Monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      readOnly: splitSameAsActive,
      fontFamily:
        '"JetBrains Mono Variable", "JetBrains Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 14,
      lineHeight: 22,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      padding: { top: 8, bottom: 20 },
      lineNumbersMinChars: 3,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
    }),
    [splitSameAsActive],
  );

  const debugBreakpoints = useDebugStore((state) => state.breakpoints);
  const debugCurrentPath = useDebugStore((state) => state.currentPath);
  const debugCurrentLine = useDebugStore((state) => state.currentLine);
  // Decoration ids are per model: reusing one list across tab switches leaves
  // stale glyphs behind, because an id is unknown to every other model.
  const breakpointDecorations = useRef(new Map<string, string[]>());

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model || !activeTab || (activeTab.kind && activeTab.kind !== 'text')) return;
    const key = breakpointKey(activeTab.path);
    const lines =
      debugBreakpoints[
        Object.keys(debugBreakpoints).find((entry) => breakpointKey(entry) === key) || ''
      ] || [];
    const decorations: Monaco.editor.IModelDeltaDecoration[] = lines.map((line) => ({
      range: new monaco.Range(line, 1, line, 1),
      options: {
        glyphMarginClassName: 'dap-breakpoint-glyph',
        glyphMarginHoverMessage: { value: `Breakpoint · line ${line}` },
      },
    }));
    if (debugCurrentPath && breakpointKey(debugCurrentPath) === key && debugCurrentLine) {
      decorations.push({
        range: new monaco.Range(debugCurrentLine, 1, debugCurrentLine, 1),
        options: { isWholeLine: true, className: 'dap-current-line' },
      });
    }
    breakpointDecorations.current.set(
      key,
      model.deltaDecorations(breakpointDecorations.current.get(key) || [], decorations),
    );
  }, [activeTab?.path, debugBreakpoints, debugCurrentPath, debugCurrentLine]);

  const requestClose = (path: string) => {
    const tab = useEditorStore.getState().tabs.find(
      (item) => item.path.replaceAll('\\', '/').toLowerCase() === path.replaceAll('\\', '/').toLowerCase(),
    );
    if (!tab) return;
    if (tab.dirty) setPendingClose(path);
    else closeTab(path, true);
  };

  useEffect(() => {
    const onClose = () => {
      const { activeGroup, splitPath, activePath } = useEditorStore.getState();
      const path = activeGroup === 'split' ? splitPath : activePath;
      if (path) requestClose(path);
    };
    window.addEventListener('him:close-tab', onClose);
    return () => window.removeEventListener('him:close-tab', onClose);
  }, [closeTab]);

  const closeWithoutSaving = () => {
    if (pendingClose) closeTab(pendingClose, true);
    setPendingClose(null);
  };

  const saveAndClose = async () => {
    if (!pendingClose) return;
    setSavingClose(true);
    const ok = await save(pendingClose);
    setSavingClose(false);
    if (ok) {
      closeTab(pendingClose, true);
      setPendingClose(null);
    }
  };

  const currentTab = activeGroup === 'split' && splitTab ? splitTab : activeTab;
  const relative = currentTab && workspace ? relativeTo(workspace, currentTab.path) : currentTab?.name || '';
  const segments = relative.split('/').filter(Boolean);
  const runnable = currentTab ? isRunnableTab(currentTab) : false;
  const canRunAnything = runnable || Boolean(gameProject);

  const runActiveFile = async (target: 'active' | 'new' | 'output' | 'project') => {
    setRunMenuOpen(false);
    if (target === 'project') {
      if (!workspace) {
        toast('error', 'Open a folder before running a project.', 'No workspace');
        return;
      }
      if (!(await useEditorStore.getState().saveAll())) return;
      const result = await him.gamedev.prepareRun(workspace, activeTab?.path);
      if (!result.ok) {
        toast('error', result.error, 'Could not run project');
        return;
      }
      requestTerminalCommand(result.command, { newTerminal: false });
      return;
    }
    const tab = currentTab;
    if (!tab) return;
    if (tab.dirty) {
      const saved = await useEditorStore.getState().save(tab.path);
      if (!saved) return;
    }
    const command = await resolveTabRunCommand(tab);
    if (!command) return;
    if (target === 'output') {
      const cwd = useCoreStore.getState().workspace;
      if (!cwd) {
        toast('error', 'Open a folder before running a file.', 'No workspace');
        return;
      }
      void useOutputStore.getState().runCommand(command, cwd, relativeTo(cwd, tab.path));
      return;
    }
    requestTerminalCommand(command, { newTerminal: target === 'new' });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-ink-900">
      <div className="flex h-[34px] shrink-0 items-stretch border-b border-line bg-ink-950/50">
        <div
          ref={tabBarRef}
          className="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto"
          onWheel={(event) => {
            // The strip only scrolls sideways, so a plain wheel would do nothing
            // and off-screen tabs would be unreachable.
            if (event.deltaY !== 0 && event.deltaX === 0) {
              event.currentTarget.scrollLeft += event.deltaY;
            }
          }}
        >
          {tabs.length === 0 && (
            <div className="flex items-center gap-2 px-3 text-xs text-mist-dim">
              <FileCode2 size={11} /> No file open
            </div>
          )}
          {tabs.map((tab) => {
            const isActive = tab.path === activeTab?.path;
            return (
              <div
                key={tab.path}
                data-active={isActive}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onClick={() => {
                  setActiveGroup('primary');
                  setActive(tab.path);
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) requestClose(tab.path);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') setActive(tab.path);
                }}
                title={workspace ? relativeTo(workspace, tab.path) : tab.path}
                className={cn(
                  'group relative flex h-full min-w-[120px] max-w-[210px] shrink-0 cursor-default items-center gap-1.5 border-r border-line/70 px-2.5 text-xs transition-colors',
                  isActive
                    ? 'bg-ink-900 text-mist-bright'
                    : 'bg-ink-950/30 text-mist-faint hover:bg-ink-850/70 hover:text-mist',
                )}
              >
                {isActive && <span className="absolute inset-x-0 top-0 h-[1px] bg-accent/70" />}
                <FileTypeIcon name={tab.name} size={14} />
                <span className="min-w-0 flex-1 truncate">{tab.name}</span>
                {tab.dirty && (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sand group-hover:hidden" />
                )}
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    requestClose(tab.path);
                  }}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-mist-ghost opacity-0 hover:bg-ink-750 hover:text-mist group-hover:opacity-100"
                  aria-label={`Close ${tab.name}`}
                >
                  <X size={9} />
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 border-l border-line px-1">
          {activeTab && (
            <button title="Save file (Ctrl+S)" onClick={() => void save()}
              className="flex h-7 items-center gap-1.5 rounded px-2 text-xs text-mist-dim hover:bg-ink-800 hover:text-mist-bright">
              <Save size={14} /><span className="inline">Save</span>
            </button>
          )}
          {activeTab && (
            <button
              onClick={() => {
                if (splitTab) closeSplit();
                else void openSplit(activeTab.path);
              }}
              className={cn(
                'flex h-7 w-7 items-center justify-center rounded transition-colors',
                splitTab
                  ? 'bg-accent/[0.08] text-accent-soft'
                  : 'text-mist-faint hover:bg-ink-800 hover:text-mist',
              )}
              title={splitTab ? 'Close split editor' : 'Split editor right'}
            >
              <Columns2 size={12} />
            </button>
          )}
          {!disableAgentMode && (
            <button
              onClick={toggleAiPanel}
              className={cn(
                'flex h-7 items-center gap-1 rounded px-1.5 text-xs transition-colors',
                aiPanelOpen
                  ? 'bg-accent/[0.07] text-accent-soft'
                  : 'text-mist-faint hover:bg-ink-800 hover:text-mist',
              )}
              title="Toggle synced AI chat panel"
            >
              <MessageSquare size={11} />
              <span className="hidden lg:inline">AI chat</span>
              {activeSession && (
                <span
                  className={cn(
                    'h-1 w-1 rounded-full',
                    activeSession.status === 'running'
                      ? 'animate-pulse bg-accent'
                      : activeSession.status === 'waiting'
                        ? 'bg-sand'
                        : 'bg-mint',
                  )}
                />
              )}
            </button>
          )}
          <button
            onClick={() => setBottomOpen(!bottomOpen)}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded transition-colors',
              bottomOpen
                ? 'bg-ink-800 text-mist'
                : 'text-mist-faint hover:bg-ink-800 hover:text-mist',
            )}
            title="Toggle terminal & problems (Ctrl+J)"
          >
            <PanelBottom size={12} />
          </button>
        </div>
      </div>

      {currentTab && (
        <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line/60 bg-ink-900 px-3 text-[11px] text-mist-faint">
          {segments.map((segment, index) => (
            <span key={`${segment}-${index}`} className="flex min-w-0 items-center gap-1">
              {index > 0 && <ChevronRight size={8} className="shrink-0 text-mist-ghost" />}
              <span
                className={cn(
                  'truncate',
                  index === segments.length - 1 ? 'text-mist-dim' : 'text-mist-faint',
                )}
              >
                {segment}
              </span>
            </span>
          ))}
          <div className="flex-1" />
          {currentTab.dirty && <span className="shrink-0 text-sand/80">modified</span>}
          <span className="ml-2 shrink-0 font-mono uppercase tracking-[0.08em]">
            {currentTab.kind === 'image'
              ? 'image'
              : currentTab.kind === 'pdf'
                ? 'pdf'
                : currentTab.kind === 'audio'
                  ? 'audio'
                  : currentTab.kind === 'binary'
                    ? 'binary'
                    : currentTab.kind === 'notebook'
                      ? 'notebook'
                      : currentTab.kind === 'diff'
                        ? 'diff'
                        : languageForPath(currentTab.path)}
          </span>
          {activeTab && activeGroup === 'primary' && activeTab.language === 'markdown' && (!activeTab.kind || activeTab.kind === 'text') && (
            <button
              onClick={() => setMarkdownPreview((v) => !v)}
              className={cn(
                'ml-2 flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 text-[8px] transition-colors',
                markdownPreview
                  ? 'border-accent/30 bg-accent/[0.08] text-accent-soft'
                  : 'border-line text-mist-ghost hover:text-mist',
              )}
              title="Toggle Markdown live preview"
            >
              <Eye size={9} />
              {markdownPreview ? 'Code' : 'Preview'}
            </button>
          )}
          {canRunAnything && (
            <div
              ref={runMenuRef}
              className="relative ml-2 flex h-6 shrink-0 items-stretch overflow-visible rounded border border-mint/25 bg-mint/[0.04]"
            >
              <button
                onClick={() => void runActiveFile(runnable ? 'active' : 'project')}
                className="flex items-center gap-1 rounded-l px-2 text-xs font-medium text-mint transition-colors hover:bg-mint/10"
                title={runnable ? 'Run file' : `Run ${gameProject?.label || 'project'}`}
                aria-label="Run file"
              >
                <Play size={11} fill="currentColor" />
                {runnable ? 'Run' : 'Run Project'}
              </button>
              <button
                onClick={() => setRunMenuOpen((open) => !open)}
                className="flex w-4 items-center justify-center border-l border-mint/20 text-mint/80 transition-colors hover:bg-mint/10 hover:text-mint"
                aria-label="Run options"
                aria-haspopup="menu"
                aria-expanded={runMenuOpen}
                title="Run options"
              >
                <ChevronDown size={8} />
              </button>
              {runMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-[80] mt-1 w-[238px] animate-slide-down overflow-hidden rounded-lg border border-line-strong bg-ink-800 p-1 shadow-panel"
                >
                  {runnable && (
                    <>
                      <button
                        role="menuitem"
                        onClick={() => void runActiveFile('active')}
                        className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-ink-750"
                      >
                        <Play size={11} className="mt-0.5 shrink-0 text-mint" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10px] font-medium text-mist-bright">
                            Run file
                          </span>
                          <span className="mt-0.5 block text-[11px] text-mist-faint">
                            Active terminal · saves first
                          </span>
                        </span>
                      </button>
                      <button
                        role="menuitem"
                        onClick={() => void runActiveFile('new')}
                        className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-ink-750"
                      >
                        <SquareTerminal size={11} className="mt-0.5 shrink-0 text-mist-faint" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10px] font-medium text-mist-bright">
                            Run in new terminal
                          </span>
                          <span className="mt-0.5 block text-[11px] text-mist-faint">
                            Fresh shell in the workspace
                          </span>
                        </span>
                      </button>
                      <button
                        role="menuitem"
                        onClick={() => void runActiveFile('output')}
                        className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-ink-750"
                      >
                        <ScrollText size={11} className="mt-0.5 shrink-0 text-accent" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10px] font-medium text-mist-bright">
                            Run in Output
                          </span>
                          <span className="mt-0.5 block text-[11px] text-mist-faint">
                            Output window · non-interactive
                          </span>
                        </span>
                      </button>
                    </>
                  )}
                  {gameProject && (
                    <button
                      role="menuitem"
                      onClick={() => void runActiveFile('project')}
                      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-ink-750"
                    >
                      <Gamepad2 size={11} className="mt-0.5 shrink-0 text-sand" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[10px] font-medium text-mist-bright">
                          Run project
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-mist-faint">
                          {gameProject.label}
                        </span>
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {activeTab && activeGroup === 'primary' && (activeTab.kind === undefined || activeTab.kind === 'text') && (
            <button
              onClick={() => openInlineRef.current()}
              className="ml-2 flex h-6 shrink-0 items-center gap-1 rounded border border-line px-1.5 text-[11px] text-mist-dim transition-colors hover:border-accent/25 hover:text-accent-soft"
              title="Inline edit with HIM (Ctrl+K)"
            >
              <Sparkles size={11} /> AI edit
              <Kbd>Ctrl K</Kbd>
            </button>
          )}
        </div>
      )}

      <div ref={containerRef} className="relative flex min-h-0 flex-1">
        <div
          onMouseDown={() => setActiveGroup('primary')}
          className="relative flex min-w-0 flex-1 flex-col"
        >
          {activeTab ? (
            activeTab.kind === 'image' ? (
              <ImageViewer
                dataUrl={activeTab.dataUrl}
                name={activeTab.name}
                path={activeTab.path}
              />
            ) : activeTab.kind === 'pdf' ? (
              <PdfViewer
                pdfBytes={activeTab.pdfBytes}
                name={activeTab.name}
                path={activeTab.path}
              />
            ) : activeTab.kind === 'audio' ? (
              <AudioViewer
                audioUrl={activeTab.audioUrl}
                audioBytes={activeTab.audioBytes}
                name={activeTab.name}
                path={activeTab.path}
              />
            ) : activeTab.kind === 'binary' ? (
              <BinaryViewer
                name={activeTab.name}
                path={activeTab.path}
                size={activeTab.binarySize}
              />
            ) : activeTab.kind === 'notebook' && activeTab.notebook ? (
              <NotebookView tab={activeTab} />
            ) : activeTab.kind === 'diff' ? (
              <DiffEditor
                height="100%"
                theme={monacoThemeName(appTheme)}
                original={activeTab.diffOriginal ?? ''}
                modified={activeTab.diffModified ?? ''}
                language={activeTab.language}
                originalModelPath={`inmemory://him/git/orig/${encodeURIComponent(activeTab.path)}`}
                modifiedModelPath={`inmemory://him/git/mod/${encodeURIComponent(activeTab.path)}`}
                options={{
                  readOnly: true,
                  renderSideBySide: true,
                  minimap: { enabled: false },
                  fontFamily:
                    '"JetBrains Mono Variable", "JetBrains Mono", "Cascadia Code", Consolas, monospace',
                  fontSize: 11.5,
                  lineHeight: 19,
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  wordWrap: 'on',
                  renderOverviewRuler: false,
                  overviewRulerBorder: false,
                  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
                  padding: { top: 8, bottom: 12 },
                  lineNumbersMinChars: 3,
                  glyphMargin: false,
                  diffWordWrap: 'on',
                }}
              />
            ) : markdownPreview && activeTab.language === 'markdown' ? (
              <MarkdownPreview content={activeTab.content} />
            ) : (
              <Editor
                height="100%"
                path={modelUri(activeTab.path)}
                language={activeTab.language}
                defaultValue={initialPrimaryContent}
                theme={monacoThemeName(appTheme)}
                onChange={handlePrimaryChange}
                onMount={handleMount}
                loading={
                  <div className="flex h-full items-center justify-center gap-2 bg-ink-900 text-[10px] text-mist-faint">
                    <Spinner size={11} /> Loading editor
                  </div>
                }
                options={editorOptions}
              />
            )
          ) : (
            <Welcome />
          )}
          {inlineSession && (
            <InlineCtrlK
              session={inlineSession}
              onClose={() => {
                setInlineSession(null);
                window.setTimeout(() => editorRef.current?.focus(), 20);
              }}
            />
          )}
        </div>

        {splitTab && (
          <div
            onMouseDown={() => setActiveGroup('split')}
            className={cn(
              'relative flex min-w-0 flex-1 flex-col border-l border-line',
              activeGroup === 'split' && 'ring-1 ring-inset ring-accent/25',
            )}
          >
            <div className="flex h-[26px] shrink-0 items-center gap-1.5 border-b border-line bg-ink-950/60 px-2.5 text-[10px]">
              <FileTypeIcon name={splitTab.name} size={11} />
              <span className="min-w-0 flex-1 truncate font-medium text-mist-bright">
                {splitTab.name}
              </span>
              {splitTab.dirty && <span className="h-1.5 w-1.5 rounded-full bg-sand" />}
              <button
                onClick={() => closeSplit()}
                className="flex h-4 w-4 items-center justify-center rounded text-mist-ghost hover:bg-ink-750 hover:text-mist"
                title="Close split pane"
                aria-label="Close split pane"
              >
                <X size={9} />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {splitTab.kind === 'image' ? (
                <ImageViewer
                  dataUrl={splitTab.dataUrl}
                  name={splitTab.name}
                  path={splitTab.path}
                />
              ) : splitTab.kind === 'pdf' ? (
                <PdfViewer
                  pdfBytes={splitTab.pdfBytes}
                  name={splitTab.name}
                  path={splitTab.path}
                />
              ) : splitTab.kind === 'audio' ? (
                <AudioViewer
                  audioUrl={splitTab.audioUrl}
                  audioBytes={splitTab.audioBytes}
                  name={splitTab.name}
                  path={splitTab.path}
                />
              ) : splitTab.kind === 'binary' ? (
                <BinaryViewer
                  name={splitTab.name}
                  path={splitTab.path}
                  size={splitTab.binarySize}
                />
              ) : splitTab.kind === 'notebook' && splitTab.notebook ? (
                <NotebookView tab={splitTab} />
              ) : splitTab.language === 'markdown' ? (
                <MarkdownPreview content={splitTab.content} />
              ) : (
                <Editor
                  height="100%"
                  path={
                    activeTab && splitTab.path === activeTab.path
                      ? `inmemory://him/split/${encodeURIComponent(splitTab.path)}`
                      : modelUri(splitTab.path)
                  }
                  language={splitTab.language}
                  value={splitTab.content}
                  theme={monacoThemeName(appTheme)}
                  onChange={handleSplitChange}
                  onMount={editor => {
                    splitEditorRef.current = editor;
                    editor.onDidFocusEditorText(() => setActiveGroup('split'));
                    editor.onDidDispose(() => {
                      if (splitEditorRef.current === editor) splitEditorRef.current = null;
                    });
                    attachCppAbbrev(editor);
                    setMountVersion(version => version + 1);
                  }}
                  options={splitEditorOptions}
                />
              )}
            </div>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(pendingClose)}
        onClose={() => { if (!savingClose) setPendingClose(null); }}
        className="max-w-[440px]"
      >
        <div className="p-5">
          <h3 className="text-[13px] font-semibold text-mist-bright">Save changes?</h3>
          <p className="mt-2 text-[11px] leading-relaxed text-mist-dim">
            {pendingClose?.split(/[\\/]/).pop()} has unsaved changes. Save before closing this tab?
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={savingClose} onClick={() => setPendingClose(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" disabled={savingClose} onClick={closeWithoutSaving}>
              Don't save
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={savingClose}
              onClick={() => void saveAndClose()}
            >
              Save & close
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Welcome() {
  const workspace = useCoreStore(state => state.workspace);
  const files = useCoreStore(state => state.workspaceFiles);
  const setQuickOpen = useCoreStore(state => state.setQuickOpen);
  const setHelpOpen = useCoreStore(state => state.setHelpOpen);
  const actions = [
    ...(workspace ? [{ icon: Search, label: 'Find a file', shortcut: 'Ctrl+P', run: () => setQuickOpen(true) }] : []),
    { icon: SquareTerminal, label: 'Open terminal', shortcut: '', run: () => useEditorStore.getState().setBottomTab('terminal') },
    { icon: ListFilter, label: 'Search commands', shortcut: 'Ctrl+Shift+P', run: () => setQuickOpen(true, '>') },
    { icon: CircleHelp, label: 'Getting started', shortcut: 'F1', run: () => setHelpOpen(true) },
  ];
  const name = workspace?.split(/[\\/]/).filter(Boolean).pop() || workspace;
  return (
    <div className="flex h-full overflow-y-auto">
      <section className="m-auto w-full min-w-0 max-w-[518px] px-6 py-8">
        <div className="flex items-center gap-2 text-xs font-medium text-mist-dim">
          <BrandMark size={26} alt="" /> {workspace ? 'Current project' : 'HIM+ UDE'}
        </div>
        <h1 className="mt-4 truncate text-[26px] font-semibold leading-tight tracking-tight text-mist-bright" title={workspace || undefined}>
          {name || 'Start coding'}
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-mist-dim">
          {workspace ? (files.length ? 'Search for a file by name, or create a new one.' : 'Create your first file here. Try hello.py for Python or notes.txt for plain text.')
            : 'Open a project folder, or choose an empty folder to start something new.'}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {workspace && (
            <Button variant="primary" className="min-h-9" icon={<FilePlus2 size={15} />} onClick={() => void newProjectFile()}>
              New file <span className="ml-1 text-[11px] opacity-75">Ctrl+N</span>
            </Button>
          )}
          <Button variant={workspace ? 'secondary' : 'primary'} className="min-h-9" icon={<FolderOpen size={15} />} onClick={() => void openWorkspace()}>
            {workspace ? 'Change folder' : 'Open folder'}
          </Button>
        </div>
        <div className="mt-7 border-t border-line pt-2">
          {actions.map(({ icon: Icon, label, shortcut, run }) => (
            <button key={label} onClick={run} className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-[13px] text-mist hover:bg-ink-800 hover:text-mist-bright">
              <Icon size={16} className="text-mist-dim" /> {label}
              <span className="ml-auto">{shortcut ? <kbd>{shortcut}</kbd> : <ChevronRight size={14} />}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
