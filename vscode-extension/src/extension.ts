import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MissionControlProvider } from './chatView';
import { CHAT_CONTAINER, HimCodeActionProvider, registerCommands } from './commands';
import { readFimState, writeFimState } from './himConfigEdit';
import { defaultHimConfigPath, resetHimRuntimeCache } from './himConfig';
import { PROPOSAL_SCHEME } from './proposals';
import { readSettings } from './settings';
import { registerHimFim } from './fim';

function desktopCandidates(): string[] {
  const configured = readSettings().desktopPath;
  return [
    configured || '',
    'D:\\HIM+\\release\\HIM+-win32-x64\\HIM+.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'HIM+', 'HIM+.exe'),
    path.join(process.env.ProgramFiles || '', 'HIM+', 'HIM+.exe'),
  ].filter(Boolean);
}

function resolveDesktop(): string | null {
  for (const candidate of desktopCandidates()) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // try the next location
    }
  }
  return null;
}

async function openConfig(): Promise<void> {
  const file = defaultHimConfigPath(readSettings().configPath);
  if (!fs.existsSync(file)) {
    const action = await vscode.window.showInformationMessage(
      'HIM+ has not written its configuration yet. You can still use HIM+ by connecting a provider in the chat panel.',
      'Connect a provider',
    );
    if (action === 'Connect a provider') {
      await vscode.commands.executeCommand('him.openChat');
    }
    return;
  }
  await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
}

async function openDesktop(): Promise<void> {
  const executable = resolveDesktop();
  if (!executable) {
    const action = await vscode.window.showErrorMessage(
      'HIM+ desktop app was not found. Set "him.desktopPath" to HIM+.exe.',
      'Open Settings',
    );
    if (action === 'Open Settings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'him.desktopPath');
    }
    return;
  }
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  try {
    spawn(executable, workspace ? ['--workspace', workspace] : [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    }).unref();
  } catch (error) {
    void vscode.window.showErrorMessage(
      `Could not launch HIM+: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * `him.toggleFim` — flips `fim.enabled` in the HIM+ desktop app's config.json.
 * The desktop app owns that flag, so this is the only place the extension writes
 * it; the setting in `him.autocomplete.enabled` is a separate, extension-side gate.
 */
async function toggleFimInApp(): Promise<void> {
  const file = defaultHimConfigPath(readSettings().configPath);
  const state = readFimState(file);
  if (!state.found) {
    await vscode.window.showWarningMessage(
      `HIM+ config.json was not found at ${file}. Connect a provider in the chat panel instead.`,
    );
    return;
  }
  const next = !state.enabled;
  const result = writeFimState(file, { enabled: next });
  if (!result.ok) {
    await vscode.window.showErrorMessage(`Could not update HIM+ FIM setting: ${result.reason}`);
    return;
  }
  resetHimRuntimeCache();

  const mode = state.mode === 'fim' ? 'FIM' : 'chat';
  const action = await vscode.window.showInformationMessage(
    `HIM+ autocomplete ${next ? 'enabled' : 'disabled'} in config.json (mode: ${mode}). ` +
      'Restart the HIM+ desktop app so its in-memory config does not overwrite this change.',
    'Enable FIM mode',
  );
  if (action === 'Enable FIM mode' && state.mode !== 'fim') {
    const swapped = writeFimState(file, { mode: 'fim' });
    resetHimRuntimeCache();
    if (!swapped.ok) {
      await vscode.window.showErrorMessage(`Could not switch FIM mode: ${swapped.reason}`);
      return;
    }
    await vscode.window.showInformationMessage(
      'HIM+ autocomplete now calls the native /completions endpoint (mode: fim).',
    );
  }
}

function updateFimStatus(item: vscode.StatusBarItem): void {
  const settings = readSettings();
  const enabled = settings.autocomplete;
  const app = readFimState(defaultHimConfigPath(settings.configPath));
  const appOff = app.found && !app.enabled;
  item.text = enabled ? '$(sparkle) HIM+ FIM' : '$(circle-slash) HIM+ FIM';
  if (appOff) {
    item.text = '$(warning) HIM+ FIM off';
    item.tooltip =
      'HIM+ autocomplete is disabled in the HIM+ desktop app (fim.enabled = false in config.json). Click to enable it.';
    item.command = 'him.toggleFim';
    return;
  }
  item.tooltip = enabled
    ? 'HIM+ inline completions are on. Click to use vendor completions instead.'
    : 'HIM+ inline completions are off. Click to enable.';
  item.command = 'him.toggleAutocomplete';
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('HIM+');
  context.subscriptions.push(output);

  const provider = new MissionControlProvider(context.extensionUri, context, output);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(MissionControlProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
  context.subscriptions.push(registerHimFim(output));

  /**
   * Show the HIM+ chat view. `workbench.view.extension.<container>` activates the
   * view container, which reveals the secondary side bar when it is hidden; it is
   * a no-op while the container is already the active one, so it never fights a
   * user who hid the part.
   */
  async function revealChat(force = false): Promise<void> {
    if (!force && !readSettings().openOnStartup) return;
    try {
      await vscode.commands.executeCommand(CHAT_CONTAINER);
    } catch (error) {
      output.appendLine(`[chat] ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  registerCommands(context, provider, output, revealChat);

  context.subscriptions.push(
    vscode.commands.registerCommand('him.openDesktop', () => openDesktop()),
    vscode.commands.registerCommand('him.openConfig', () => openConfig()),
    vscode.commands.registerCommand('him.toggleFim', () => toggleFimInApp()),
    vscode.commands.registerCommand('him.reloadConfig', () => {
      resetHimRuntimeCache();
      provider.handleConfigChanged();
      void vscode.window.showInformationMessage('HIM+ configuration reloaded.');
    }),
    vscode.commands.registerCommand('him.toggleAutocomplete', async () => {
      const config = vscode.workspace.getConfiguration('him');
      await config.update(
        'autocomplete.enabled',
        !config.get<boolean>('autocomplete.enabled', true),
        vscode.ConfigurationTarget.Global,
      );
    }),
  );

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(PROPOSAL_SCHEME, {
      provideTextDocumentContent: (uri) => provider.proposalStore.proposedContent(uri.path),
    }),
  );

  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      { scheme: 'file' },
      new HimCodeActionProvider(),
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.RefactorRewrite] },
    ),
  );

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 40);
  status.text = '$(hubot) HIM+';
  status.tooltip = 'Open HIM+ chat (secondary side bar)';
  status.command = 'him.openChat';
  status.show();
  context.subscriptions.push(status);

  const fimStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 39);
  fimStatus.command = 'him.toggleAutocomplete';
  updateFimStatus(fimStatus);
  fimStatus.show();
  context.subscriptions.push(fimStatus);

  const settingsStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  settingsStatus.text = '$(gear) Settings';
  settingsStatus.tooltip = 'Open Settings';
  settingsStatus.command = 'him.openSettings';
  settingsStatus.show();
  context.subscriptions.push(settingsStatus);

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => provider.handleConfigChanged()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('him')) {
        resetHimRuntimeCache();
        updateFimStatus(fimStatus);
        provider.handleConfigChanged();
      }
    }),
  );

  // Let the workbench finish restoring the window layout before the panel is asked
  // for. On the very first run this opens the secondary side bar; afterwards the
  // workbench restores whether the part was visible and this settles to a no-op.
  setTimeout(() => void revealChat(), 900);
}

export function deactivate(): void {
  // Subscriptions are disposed by VS Code.
}
