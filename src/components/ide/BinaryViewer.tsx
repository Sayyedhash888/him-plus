import { Binary, FolderOpen, Play, Trash2 } from 'lucide-react';
import { him, cleanErrorMessage } from '../../lib/bridge';
import { useCoreStore } from '../../store/core';
import { useEditorStore } from '../../store/editor';
import { toast } from '../../store/toast';
import { Button } from '../ui';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function describeBinary(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.exe')) return 'Windows Executable';
  if (lower.endsWith('.obj') || lower.endsWith('.o')) return 'Compiled Object File';
  if (lower.endsWith('.dll') || lower.endsWith('.so') || lower.endsWith('.dylib')) {
    return 'Dynamic Library';
  }
  if (lower.endsWith('.lib') || lower.endsWith('.a')) return 'Static Library';
  if (lower.endsWith('.pdb')) return 'Debug Symbols';
  return 'Binary File';
}

/** Friendly artifact card shown instead of an error toast when opening .exe/.obj/binary files. */
export function BinaryViewer({
  name,
  path,
  size,
}: {
  name: string;
  path: string;
  size?: number;
}) {
  const isExe = name.toLowerCase().endsWith('.exe');
  const closeTab = useEditorStore((state) => state.closeTab);
  const requestTerminalCommand = useEditorStore((state) => state.requestTerminalCommand);

  const runExecutable = () => {
    requestTerminalCommand(`& "${path}"`, { newTerminal: false });
  };

  const deleteArtifact = async () => {
    try {
      await him.fs.trash(path);
      closeTab(path);
      useCoreStore.getState().bumpFs();
      void useCoreStore.getState().refreshGit();
      toast('success', `${name} moved to the recycle bin.`, 'Deleted');
    } catch (error) {
      toast('error', cleanErrorMessage(error), 'Delete failed');
    }
  };

  return (
    <div className="flex h-full flex-col items-center justify-center bg-ink-950 p-6">
      <div className="w-full max-w-[440px] rounded-xl border border-line bg-ink-900/75 p-6 text-center shadow-panel">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-ink-850">
          <Binary size={18} className="text-mist-faint" />
        </div>
        <div className="truncate font-mono text-[12px] font-medium text-mist-bright">{name}</div>
        <div className="mt-1 text-[10px] text-mist-faint">
          {describeBinary(name)}
          {size !== undefined ? ` · ${formatBytes(size)}` : ''}
        </div>
        <p className="mt-3 text-[9.5px] leading-relaxed text-mist-ghost">
          This is a compiled or binary artifact, so it cannot be edited as text.
          {isExe ? ' New C/C++ builds are compiled to a temp folder so your workspace stays clean.' : ''}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {isExe && (
            <Button
              size="xs"
              variant="primary"
              icon={<Play size={10} fill="currentColor" />}
              onClick={runExecutable}
            >
              Run executable
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            icon={<FolderOpen size={10} />}
            onClick={() => him.app.showItemInFolder(path)}
          >
            Reveal
          </Button>
          <Button
            size="xs"
            variant="danger"
            icon={<Trash2 size={10} />}
            onClick={() => void deleteArtifact()}
          >
            Delete
          </Button>
        </div>
      </div>
    </div>
  );
}
