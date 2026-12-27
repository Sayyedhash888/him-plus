import { useEffect, useRef, useState } from 'react';
import { him } from '../lib/bridge';
import { relativeTo } from '../lib/utils';
import { useCoreStore } from '../store/core';
import { useEditorStore } from '../store/editor';
import { Button } from './ui';
import { FileTypeIcon } from './FileIcon';

export function ExitGuard() {
  const dialog = useRef<HTMLDialogElement>(null);
  const discard = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const workspace = useCoreStore(state => state.workspace);
  const tabs = useEditorStore(state => state.tabs);
  const dirty = tabs.filter(tab => tab.dirty);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (discard.current || !useEditorStore.getState().tabs.some(tab => tab.dirty)) return;
      event.preventDefault();
      event.returnValue = false;
      if (!dialog.current?.open) {
        setFailed(false);
        dialog.current?.showModal();
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);

  const saveAndExit = async () => {
    setSaving(true);
    setFailed(false);
    try {
      if (await useEditorStore.getState().saveAll()) him.window.close();
      else setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog ref={dialog} id="exit-guard" aria-labelledby="exit-title"
      onCancel={event => { if (saving) event.preventDefault(); }}
      className="m-auto w-[min(480px,92vw)] rounded-xl border border-line-strong bg-ink-850 p-5 text-mist-bright shadow-panel backdrop:bg-black/60">
      <h2 id="exit-title" className="text-sm font-semibold">
        {dirty.length ? 'Save changes before closing HIM+?' : 'All changes saved. Close HIM+?'}
      </h2>
      {dirty.length > 0 && (
        <ul className="mt-4 max-h-[40vh] overflow-auto rounded-md border border-line bg-ink-900 py-1">
          {dirty.map(tab => (
            <li key={tab.path} title={tab.path} className="flex items-center gap-2 px-3 py-1.5 font-mono text-xs">
              <FileTypeIcon name={tab.name} />
              <span className="break-all">{workspace ? relativeTo(workspace, tab.path) : tab.path}</span>
            </li>
          ))}
        </ul>
      )}
      {failed && dirty.length > 0 && (
        <p role="alert" className="mt-3 text-xs text-mist">
          The listed files still have unsaved changes. Retry or cancel to review them.
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={saving} onClick={() => dialog.current?.close()}>Cancel</Button>
        {dirty.length > 0 && (
          <Button size="sm" variant="danger" disabled={saving} onClick={() => {
            discard.current = true;
            him.window.close();
          }}>Discard changes</Button>
        )}
        <Button size="sm" variant="primary" loading={saving} onClick={saveAndExit}>
          {dirty.length ? 'Save all & close' : 'Close'}
        </Button>
      </div>
    </dialog>
  );
}
