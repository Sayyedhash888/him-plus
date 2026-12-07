import * as vscode from 'vscode';
import {
  applyEdit,
  diffLines,
  diffStats,
  type DiffLine,
  type EditProposal,
} from './shared/edits';
import type { EditStatus, PendingEditView } from './shared/protocol';
import { insideWorkspace, requireWorkspaceRoot, toRelative } from './workspace';

/**
 * Edit proposals the agent has made, waiting for the user to apply or discard.
 *
 * A proposal never touches the workspace on its own: `propose` only validates the
 * replacement against the file as it is right now and renders a diff, and `apply`
 * re-validates before writing, because the file can change between the two.
 */

export const PROPOSAL_SCHEME = 'him-proposal';

export interface PendingEdit {
  id: string;
  sessionId: string;
  path: string;
  absolute: string;
  oldText: string;
  newText: string;
  explanation: string;
  status: EditStatus;
  createdAt: number;
  isNewFile: boolean;
  diff: DiffLine[];
  added: number;
  removed: number;
  /** The full file content this proposal would produce, for the diff preview. */
  proposedText: string;
  error?: string;
}

export type ProposeResult =
  | { ok: true; edit: PendingEdit }
  | { ok: false; reason: string };

const MAX_DIFF_LINES = 400;

function viewOf(edit: PendingEdit): PendingEditView {
  return {
    id: edit.id,
    path: edit.path,
    explanation: edit.explanation,
    status: edit.status,
    added: edit.added,
    removed: edit.removed,
    isNewFile: edit.isNewFile,
    diff: edit.diff.slice(0, MAX_DIFF_LINES),
    error: edit.error,
  };
}

async function currentText(absolute: string): Promise<{ text: string; exists: boolean }> {
  const open = vscode.workspace.textDocuments.find(
    (document) => document.uri.fsPath.toLowerCase() === absolute.toLowerCase(),
  );
  if (open) return { text: open.getText(), exists: true };
  try {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(absolute));
    return { text: new TextDecoder().decode(bytes), exists: true };
  } catch {
    return { text: '', exists: false };
  }
}

export class ProposalStore {
  private readonly edits = new Map<string, PendingEdit>();

  constructor(private readonly onChange: () => void) {}

  /** Proposals for one session, newest last. */
  list(sessionId: string): PendingEditView[] {
    return [...this.edits.values()]
      .filter((edit) => edit.sessionId === sessionId)
      .map(viewOf);
  }

  get(id: string): PendingEdit | undefined {
    return this.edits.get(id);
  }

  proposedContent(id: string): string {
    return this.edits.get(id)?.proposedText ?? '';
  }

  clearSession(sessionId: string): void {
    for (const [id, edit] of this.edits) {
      if (edit.sessionId === sessionId) this.edits.delete(id);
    }
    this.onChange();
  }

  async propose(sessionId: string, proposal: EditProposal): Promise<ProposeResult> {
    const root = requireWorkspaceRoot();
    let absolute: string;
    try {
      absolute = insideWorkspace(root, proposal.path);
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
    const relative = toRelative(root, absolute);
    const { text, exists } = await currentText(absolute);

    if (!exists) {
      if (proposal.oldText) {
        return {
          ok: false,
          reason: `${relative} does not exist. To create a new file, call propose_edit with an empty oldText.`,
        };
      }
      if (!proposal.newText) {
        return { ok: false, reason: 'newText is empty, so there is nothing to create.' };
      }
    }

    const outcome = exists ? applyEdit(text, proposal.oldText, proposal.newText) : null;
    if (outcome && !outcome.ok) {
      if (outcome.reason === 'not-found') {
        return {
          ok: false,
          reason:
            `oldText was not found in ${relative}. Read the file again and copy the exact text ` +
            'to replace, including indentation and blank lines.',
        };
      }
      if (outcome.reason === 'ambiguous') {
        return {
          ok: false,
          reason: `oldText matches more than one place in ${relative}. Include more surrounding lines so the replacement is unambiguous.`,
        };
      }
      return { ok: false, reason: `${relative} already exists; oldText is required to edit it.` };
    }

    const proposedText = outcome ? outcome.text : proposal.newText;
    const diff = diffLines(exists ? text : '', proposedText, 3);
    const stats = diffStats(diff);
    const edit: PendingEdit = {
      id: `edit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      sessionId,
      path: relative,
      absolute,
      oldText: proposal.oldText,
      newText: proposal.newText,
      explanation: (proposal.explanation || '').trim(),
      status: 'pending',
      createdAt: Date.now(),
      isNewFile: !exists,
      diff,
      added: stats.added,
      removed: stats.removed,
      proposedText,
    };
    this.edits.set(edit.id, edit);
    this.onChange();
    return { ok: true, edit };
  }

  discard(id: string): void {
    const edit = this.edits.get(id);
    if (!edit || edit.status !== 'pending') return;
    edit.status = 'discarded';
    this.onChange();
  }

  /** Re-validates against the file as it is now, then applies through a WorkspaceEdit. */
  async apply(id: string): Promise<{ ok: boolean; reason?: string }> {
    const edit = this.edits.get(id);
    if (!edit) return { ok: false, reason: 'That proposal is gone.' };
    if (edit.status !== 'pending') return { ok: false, reason: `Already ${edit.status}.` };

    const uri = vscode.Uri.file(edit.absolute);
    const { text, exists } = await currentText(edit.absolute);
    if (edit.isNewFile && exists) {
      edit.status = 'failed';
      edit.error = `${edit.path} was created by something else since this proposal was made.`;
      this.onChange();
      return { ok: false, reason: edit.error };
    }

    const workspaceEdit = new vscode.WorkspaceEdit();
    if (!exists) {
      workspaceEdit.createFile(uri, { overwrite: false, ignoreIfExists: true });
      workspaceEdit.insert(uri, new vscode.Position(0, 0), edit.newText);
    } else {
      const outcome = applyEdit(text, edit.oldText, edit.newText);
      if (!outcome.ok) {
        edit.status = 'failed';
        edit.error =
          outcome.reason === 'not-found'
            ? `${edit.path} changed since this proposal was made; the text to replace is gone.`
            : outcome.reason === 'ambiguous'
              ? `${edit.path} changed and the text to replace now appears more than once.`
              : `${edit.path} needs an oldText to edit.`;
        this.onChange();
        return { ok: false, reason: edit.error };
      }
      const document = await vscode.workspace.openTextDocument(uri);
      const range = new vscode.Range(
        document.positionAt(outcome.start),
        document.positionAt(outcome.end),
      );
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      const replacement = edit.newText.replace(/\r\n/g, '\n').replace(/\n/g, eol);
      workspaceEdit.replace(uri, range, replacement);
    }

    const applied = await vscode.workspace.applyEdit(workspaceEdit);
    if (!applied) {
      edit.status = 'failed';
      edit.error = 'The editor refused the change.';
      this.onChange();
      return { ok: false, reason: edit.error };
    }

    edit.status = 'applied';
    edit.error = undefined;
    this.onChange();

    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document, { preview: false });
    const firstChange = edit.diff.find((line) => line.type === 'add' || line.type === 'del');
    const line = Math.max(0, (firstChange?.newLine ?? firstChange?.oldLine ?? 1) - 1);
    const position = new vscode.Position(line, 0);
    editor.selection = new vscode.Selection(position, position);
    editor.revealRange(
      new vscode.Range(position, position),
      vscode.TextEditorRevealType.InCenterIfOutsideViewport,
    );
    return { ok: true };
  }

  /** Opens a side-by-side diff of the file against the proposal. */
  async preview(id: string): Promise<void> {
    const edit = this.edits.get(id);
    if (!edit) return;
    const right = vscode.Uri.parse(`${PROPOSAL_SCHEME}:${edit.id}`);
    await vscode.commands.executeCommand(
      'vscode.diff',
      vscode.Uri.file(edit.absolute),
      right,
      `HIM+ proposal · ${edit.path}`,
      { preview: true },
    );
  }
}
