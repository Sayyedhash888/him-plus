import { useEffect, useRef } from 'react';
import { Bot, FilePlus2, FolderOpen, Search, SquareTerminal, X, ListFilter, Save } from 'lucide-react';
import { useCoreStore } from '../store/core';
import { useConfigStore } from '../store/config';
import { useEditorStore } from '../store/editor';
import { newProjectFile, openWorkspace, switchMode } from '../lib/actions';
import { IconButton } from './ui';

export function GettingStarted() {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = useCoreStore(state => state.helpOpen);
  const setOpen = useCoreStore(state => state.setHelpOpen);
  const workspace = useCoreStore(state => state.workspace);
  const mode = useCoreStore(state => state.mode);
  const agents = useConfigStore(state => !state.config?.prefs.disableAgentMode);
  const hasFile = useEditorStore(state => !!state.activePath);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  const actions = [
    { icon: FolderOpen, label: 'Open a folder', hint: 'Choose where your project files live.', key: '', run: () => openWorkspace() },
    { icon: FilePlus2, label: 'Create a file', hint: workspace ? 'Give it a name like hello.py or notes.txt.' : 'Choose a folder first, then name your file.', key: mode === 'ide' ? 'Ctrl+N' : '', run: newProjectFile },
    ...(workspace ? [{ icon: Search, label: 'Find a file', hint: 'Add :42 to a file name to jump to line 42.', key: 'Ctrl+P', run: () => useCoreStore.getState().setQuickOpen(true) }] : []),
    ...(mode === 'ide' && hasFile ? [{ icon: Save, label: 'Save this file', hint: 'Ctrl+Shift+S saves all files. Ctrl+W closes this tab.', key: 'Ctrl+S', run: () => useEditorStore.getState().save() }] : []),
    ...(mode === 'ide' ? [{ icon: FilePlus2, label: 'Reopen a closed file', hint: 'Ctrl+Tab and Ctrl+Shift+Tab cycle through open files.', key: 'Ctrl+Shift+T', run: () => useEditorStore.getState().reopenClosed() }] : []),
    { icon: SquareTerminal, label: 'Open the terminal', hint: 'Type commands here. Ctrl+J toggles the bottom panel.', key: '', run: () => { switchMode('ide'); useEditorStore.getState().setBottomTab('terminal'); } },
    { icon: ListFilter, label: 'Find a command', hint: 'Search actions by name, including settings and themes.', key: 'Ctrl+Shift+P', run: () => useCoreStore.getState().setQuickOpen(true, '>') },
    ...(agents ? [{ icon: Bot, label: mode === 'ide' ? 'Try AI agents' : 'Switch to the editor', hint: mode === 'ide' ? 'Ask questions about your project or review suggested edits.' : 'Write and run code without connecting an AI model.', key: 'Ctrl+Shift+M', run: () => switchMode(mode === 'ide' ? 'agent' : 'ide') }] : []),
  ];
  return (
    <dialog ref={dialog} aria-labelledby="help-title" onCancel={() => setOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}
      className="m-auto max-h-[86vh] w-[min(540px,92vw)] overflow-y-auto rounded-xl border border-line-strong bg-ink-850 p-0 text-mist-bright shadow-panel backdrop:bg-black/60">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 id="help-title" className="text-lg font-semibold">Getting started</h2>
        <IconButton label="Close help (Esc)" onClick={() => setOpen(false)}><X size={16} /></IconButton>
      </div>
      <div className="p-2">
        {actions.map(({ icon: Icon, label, hint, key, run }) => (
          <button key={label} className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-ink-750"
            onClick={() => { dialog.current?.close(); setOpen(false); void run(); }}>
            <Icon size={17} className="shrink-0 text-accent" />
            <span className="flex-1 text-[13px] font-medium">{label}
              <span className="mt-0.5 block text-xs font-normal leading-relaxed text-mist-dim">{hint}</span>
            </span>
            {key && <kbd>{key}</kbd>}
          </button>
        ))}
      </div>
      <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-mist-dim">
        To run code, open a supported file and select <strong>Run</strong> above the editor. Results appear in the terminal unless you choose Run in Output.
      </p>
    </dialog>
  );
}
