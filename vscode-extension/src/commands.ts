import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { runHimAgent } from './agent';
import { readSettings } from './settings';
import { activeSelection, diagnosticsText, workspaceRoot, type SelectionContext } from './workspace';
import type { MissionControlProvider } from './chatView';

const execFileAsync = promisify(execFile);

const CHAT_CONTAINER = 'workbench.view.extension.him-chat';

type SelectionTask =
  | 'explain'
  | 'fix'
  | 'refactor'
  | 'tests'
  | 'document'
  | 'review'
  | 'optimize';

const TASK_INSTRUCTIONS: Record<SelectionTask, string> = {
  explain: 'Explain what this code does, why it is written this way, and anything surprising.',
  fix: 'Find the bug in this code and propose a fix with propose_edit. Say what was wrong first.',
  refactor: 'Refactor this code for clarity without changing behaviour. Propose the change with propose_edit.',
  tests: 'Write tests for this code. Propose them with propose_edit in the right test file, and say how to run them.',
  document: 'Add doc comments to this code. Propose the change with propose_edit.',
  review: 'Review this code for correctness, edge cases and security problems. Report concrete issues with file:line.',
  optimize: 'Find the performance problem in this code and propose a change with propose_edit. Measure or reason about the win.',
};

function selectionPrompt(task: SelectionTask, selection: SelectionContext, problems: string): string {
  const header = `${TASK_INSTRUCTIONS[task]}\n\nFrom \`${selection.path}\` lines ${selection.startLine}-${selection.endLine}:`;
  const code = `\`\`\`${selection.language}\n${selection.text}\n\`\`\``;
  const tail = problems ? `\n\nProblems reported for this file:\n${problems}` : '';
  return `${header}\n\n${code}${tail}`;
}

/** Reads the staged diff (or the working-tree diff when nothing is staged). */
async function readGitDiff(root: string): Promise<string> {
  const run = async (args: string[]): Promise<string> => {
    const { stdout } = await execFileAsync('git', args, {
      cwd: root,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  };
  let diff = '';
  try {
    diff = await run(['diff', '--cached', '--unified=2']);
  } catch (error) {
    throw new Error(
      `git is not available in this workspace: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!diff.trim()) diff = await run(['diff', '--unified=2']);
  return diff;
}

async function setCommitMessage(message: string): Promise<boolean> {
  try {
    const git = vscode.extensions.getExtension('vscode.git')?.exports?.getAPI?.(1);
    const repository = git?.repositories?.[0];
    if (repository?.inputBox) {
      repository.inputBox.value = message;
      return true;
    }
  } catch {
    // Fall through to the clipboard.
  }
  return false;
}

export function registerCommands(
  context: vscode.ExtensionContext,
  provider: MissionControlProvider,
  output: vscode.OutputChannel,
  revealChat: (force?: boolean) => Promise<void>,
): void {
  const register = (id: string, handler: (...args: unknown[]) => unknown): void => {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  };

  const withSelection = async (task: SelectionTask): Promise<void> => {
    const selection = activeSelection();
    if (!selection) {
      void vscode.window.showInformationMessage('Select some code first.');
      return;
    }
    const problems = task === 'fix' || task === 'review' ? diagnosticsText(selection.path, 15) : '';
    await revealChat(true);
    await provider.send(selectionPrompt(task, selection, problems));
  };

  register('him.openChat', () => revealChat(true));
  register('him.focusChat', () => revealChat(true));
  register('him.openSettings', () =>
    vscode.commands.executeCommand('workbench.action.openSettings', 'him.'),
  );
  register('him.newChat', async () => {
    provider.newChat();
    await revealChat(true);
  });

  register('him.explainSelection', () => withSelection('explain'));
  register('him.fixSelection', () => withSelection('fix'));
  register('him.refactorSelection', () => withSelection('refactor'));
  register('him.generateTests', () => withSelection('tests'));
  register('him.documentSelection', () => withSelection('document'));
  register('him.reviewSelection', () => withSelection('review'));
  register('him.optimizeSelection', () => withSelection('optimize'));

  register('him.attachFile', async () => {
    await revealChat(true);
    provider.attach('file');
  });
  register('him.attachSelection', async () => {
    await revealChat(true);
    provider.attach('selection');
  });
  register('him.attachProblems', async () => {
    await revealChat(true);
    provider.attach('problems');
  });

  register('him.generateCommitMessage', async () => {
    const root = workspaceRoot();
    if (!root) {
      void vscode.window.showWarningMessage('Open a git repository first.');
      return;
    }
    let diff: string;
    try {
      diff = await readGitDiff(root);
    } catch (error) {
      void vscode.window.showErrorMessage(
        error instanceof Error ? error.message : String(error),
      );
      return;
    }
    if (!diff.trim()) {
      void vscode.window.showInformationMessage('There are no changes to describe.');
      return;
    }

    const settings = readSettings();
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.SourceControl, title: 'HIM+ is writing a commit message…' },
      async () => {
        try {
          const message = await runHimAgent({
            prompt: [
              'Write a commit message for this diff.',
              'Use the Conventional Commits style: a one-line subject under 72 characters, then a blank line, then at most three short bullet lines for the important changes.',
              'Reply with the message only — no code fences, no commentary.',
              '',
              diff.slice(0, 12_000),
            ].join('\n'),
            history: [],
            signal: new AbortController().signal,
            onEvent: () => undefined,
            stream: false,
            configPath: settings.configPath,
            apiKey: settings.apiKey,
            standalone: settings.standalone,
          });
          const cleaned = message.trim().replace(/^```[a-z]*\n?|```$/g, '').trim();
          const applied = await setCommitMessage(cleaned);
          if (!applied) {
            await vscode.env.clipboard.writeText(cleaned);
            void vscode.window.showInformationMessage(
              'Commit message copied to the clipboard — paste it into the Source Control input.',
            );
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          output.appendLine(`[commit] ${detail}`);
          void vscode.window.showErrorMessage(`HIM+ could not write a commit message: ${detail}`);
        }
      },
    );
  });
}

/** Lightbulb entries: the same tasks the editor context menu offers. */
export class HimCodeActionProvider implements vscode.CodeActionProvider {
  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    const add = (task: SelectionTask, title: string, kind: vscode.CodeActionKind): void => {
      const action = new vscode.CodeAction(title, kind);
      action.command = { command: `him.${task}Selection`, title };
      actions.push(action);
    };

    if (!range.isEmpty) {
      add('explain', 'HIM+: Explain this code', vscode.CodeActionKind.Empty);
      add('refactor', 'HIM+: Refactor this code', vscode.CodeActionKind.RefactorRewrite);
      add('tests', 'HIM+: Write tests for this code', vscode.CodeActionKind.RefactorRewrite);
      add('document', 'HIM+: Document this code', vscode.CodeActionKind.RefactorRewrite);
      add('optimize', 'HIM+: Optimise this code', vscode.CodeActionKind.RefactorRewrite);
    }
    if (context.diagnostics.length) {
      const action = new vscode.CodeAction('HIM+: Fix this problem', vscode.CodeActionKind.QuickFix);
      action.command = { command: 'him.fixSelection', title: 'HIM+: Fix this problem' };
      action.diagnostics = [...context.diagnostics];
      action.isPreferred = true;
      actions.push(action);
    }
    return actions;
  }
}

export { CHAT_CONTAINER };
