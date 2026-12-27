import { useEditorStore } from '../../store/editor';
import { useConfigStore } from '../../store/config';
import { usePanelSize } from '../../lib/usePanelSize';
import { useViewportSize } from '../../lib/hooks';
import { PanelResizeHandle } from '../PanelResizeHandle';
import { ActivityRail } from './ActivityRail';
import { AiSidebar } from './AiSidebar';
import { BottomDock } from './BottomDock';
import { EditorArea } from './EditorArea';
import { FileExplorer } from './FileExplorer';
import { GitPane } from './GitPane';
import { ExtensionsPane } from './ExtensionsPane';
import { DebugPane } from './DebugPane';
import { SearchPane } from './SearchPane';

export function IdeMode({ active }: { active: boolean }) {
  const sidebarOpen = useEditorStore((state) => state.sidebarOpen);
  const sidebarView = useEditorStore((state) => state.sidebarView);
  const disableAgentMode = useConfigStore(
    (state) => state.config?.prefs.disableAgentMode === true,
  );
  const aiPanelOpen = useEditorStore((state) => state.aiPanelOpen) && !disableAgentMode;
  const viewport = useViewportSize();
  const sidebar = usePanelSize({
    key: 'ide.sidebar',
    initial: 254,
    min: 200,
    max: 560,
    side: 'left',
  });
  const aiPanel = usePanelSize({
    key: 'ide.aiPanel',
    initial: 344,
    min: 280,
    max: 820,
    side: 'right',
  });

  // Keep the editor column usable: the rail, both handles and a 360px editor
  // have to fit before either panel may take more width.
  const budget = Math.max(480, viewport.width - 64 - 8 - 360);
  const sidebarMax = Math.max(200, Math.min(560, budget - (aiPanelOpen ? aiPanel.size : 0)));
  const aiPanelMax = Math.max(280, Math.min(820, budget - (sidebarOpen ? sidebar.size : 0)));
  const sidebarSize = Math.min(sidebar.size, sidebarMax);
  const aiPanelSize = Math.min(aiPanel.size, aiPanelMax);

  return (
    <div className="flex h-full min-h-0 bg-ink-900">
      <ActivityRail />
      {sidebarOpen && (
        <aside
          style={{ width: sidebarSize }}
          className="shrink-0 overflow-hidden border-r border-line"
        >
          {sidebarView === 'explorer' ? (
            <FileExplorer />
          ) : sidebarView === 'git' ? (
            <GitPane />
          ) : sidebarView === 'debug' ? (
            <DebugPane />
          ) : sidebarView === 'extensions' ? (
            <ExtensionsPane />
          ) : (
            <SearchPane />
          )}
        </aside>
      )}
      {sidebarOpen && (
        <PanelResizeHandle
          onStart={sidebar.startResize}
          onReset={sidebar.reset}
          onNudge={sidebar.nudge}
          value={sidebar.size}
          min={sidebar.min}
          max={sidebar.max}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <EditorArea active={active} />
        <BottomDock active={active} />
      </div>
      {aiPanelOpen && (
        <PanelResizeHandle
          onStart={aiPanel.startResize}
          onReset={aiPanel.reset}
          onNudge={aiPanel.nudge}
          value={aiPanel.size}
          min={aiPanel.min}
          max={aiPanel.max}
        />
      )}
      {aiPanelOpen && <AiSidebar active={active} width={aiPanelSize} />}
    </div>
  );
}
