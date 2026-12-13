import * as vscode from 'vscode';
import crypto from 'node:crypto';
import { runHimAgent, type AgentToolContext, type HimChatMessage } from './agent';
import {
  createSession,
  deriveTitle,
  describeSubagents,
  findSession,
  normalizeSessions,
  subagentReport,
  subagentTaskPrompt,
  type ChatSession,
  type SubagentRunInfo,
} from './sessions';
import { readFimState } from './himConfigEdit';
import {
  defaultHimConfigPath,
  resetHimRuntimeCache,
  resolveHimModel,
  resolveHimRuntime,
} from './himConfig';
import { ProposalStore } from './proposals';
import { readSettings, saveStandaloneProvider } from './settings';
import {
  activeSelection,
  diagnosticsText,
  openFileAt,
  toRelative,
  workspaceRoot,
} from './workspace';
import type {
  ChatState,
  ContextItem,
  HostMessage,
  ModelChoice,
  WebviewMessage,
} from './shared/protocol';

const CHAT_KEY = 'him.chat.v1';
const SESSIONS_KEY = 'him.sessions.v1';
const ACTIVE_SESSION_KEY = 'him.sessions.active.v1';
const SELECTED_MODEL_KEY = 'him.chat.model.v1';
const MAX_SESSIONS = 20;
const MAX_CONTEXT_ITEMS = 6;

function contextBlock(items: ContextItem[]): string {
  if (!items.length) return '';
  const blocks = items.map((item) => `[${item.kind}] ${item.label}\n${item.detail}`);
  return `\n\n---\nAttached context (the user attached this to the message):\n${blocks.join('\n\n')}`;
}

export class MissionControlProvider implements vscode.WebviewViewProvider {
  static readonly viewType = 'him.chat';

  private view: vscode.WebviewView | null = null;
  private sessions: ChatSession[] = [];
  private activeSessionId = '';
  private subagents: Array<SubagentRunInfo & { sessionId: string }> = [];
  private subagentControllers = new Map<string, AbortController>();
  private runningSessionId: string | null = null;
  private running = false;
  private controller: AbortController | null = null;
  private selectedModel: { providerId: string; modelId: string } | null = null;
  private notice: ChatState['notice'] = null;
  private contextItems: ContextItem[] = [];
  private readonly proposals: ProposalStore;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel,
  ) {
    this.proposals = new ProposalStore(() => void this.postState());
    const storedModel = context.workspaceState.get<{ providerId: string; modelId: string } | null>(
      SELECTED_MODEL_KEY,
      null,
    );
    this.selectedModel = storedModel?.providerId && storedModel?.modelId ? storedModel : null;
    const stored = normalizeSessions(
      context.workspaceState.get(SESSIONS_KEY),
      context.workspaceState.get<HimChatMessage[]>(CHAT_KEY, []),
    );
    this.sessions = stored.sessions;
    this.activeSessionId = stored.activeId || this.sessions[0]?.id || '';
  }

  get proposalStore(): ProposalStore {
    return this.proposals;
  }

  private get activeSession(): ChatSession {
    const found = findSession(this.sessions, this.activeSessionId);
    if (found) return found;
    const session = createSession();
    this.sessions.push(session);
    this.activeSessionId = session.id;
    return session;
  }

  private post(message: HostMessage): void {
    void this.view?.webview.postMessage(message);
  }

  private async persistSessions(): Promise<void> {
    const active = this.activeSession;
    await this.context.workspaceState.update(SESSIONS_KEY, this.sessions);
    await this.context.workspaceState.update(ACTIVE_SESSION_KEY, this.activeSessionId);
    // Keep the legacy single-transcript key in sync for older builds.
    await this.context.workspaceState.update(CHAT_KEY, active.history.slice(-30));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((message: WebviewMessage) => {
      void this.handleMessage(message).catch((error) => {
        const detail = error instanceof Error ? error.message : String(error);
        this.output.appendLine(`[ui] ${detail}`);
      });
    });
    view.onDidDispose(() => {
      this.view = null;
    });
  }

  handleConfigChanged(): void {
    void this.postState();
  }

  newChat(): void {
    this.stopRun();
    const session = createSession();
    this.sessions.push(session);
    if (this.sessions.length > MAX_SESSIONS) this.sessions = this.sessions.slice(-MAX_SESSIONS);
    this.activeSessionId = session.id;
    this.notice = null;
    this.contextItems = [];
    void this.persistSessions();
    void this.postState();
  }

  selectSession(sessionId: string): void {
    if (!findSession(this.sessions, sessionId)) return;
    if (sessionId === this.activeSessionId) return;
    this.stopRun();
    this.activeSessionId = sessionId;
    this.notice = null;
    this.contextItems = [];
    void this.persistSessions();
    void this.postState();
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (this.sessions.length <= 1) return;
    this.abortSubagents(sessionId);
    if (this.runningSessionId === sessionId) this.stopRun();
    this.proposals.clearSession(sessionId);
    this.sessions = this.sessions.filter((session) => session.id !== sessionId);
    if (!findSession(this.sessions, this.activeSessionId)) {
      this.activeSessionId = this.sessions[this.sessions.length - 1]?.id || '';
    }
    await this.persistSessions();
    await this.postState();
  }

  async renameSession(sessionId: string, title: string): Promise<void> {
    const session = findSession(this.sessions, sessionId);
    const next = title.trim().slice(0, 60);
    if (!session || !next) return;
    session.title = next;
    await this.persistSessions();
    await this.postState();
  }

  /** Copies the current transcript into a fresh review agent and starts it. */
  async handoff(): Promise<void> {
    const source = this.activeSession;
    const copy = createSession(
      source.history.map((message) => ({ ...message })),
      `Review: ${source.title}`,
    );
    this.sessions.push(copy);
    this.activeSessionId = copy.id;
    await this.persistSessions();
    await this.postState();
    await this.send(
      'You are a review agent receiving a handoff from another HIM+ session. Review the conversation above for correctness, regressions and missed requirements. Verify claims by reading the workspace; report concrete issues with file paths. Propose edits with propose_edit rather than describing them.',
    );
  }

  private stopRun(): void {
    this.controller?.abort();
    this.controller = null;
    this.running = false;
    this.runningSessionId = null;
    this.abortSubagents(this.activeSessionId);
  }

  /** Attaches editor state (file, selection, problems) to the next message. */
  attach(kind: ContextItem['kind']): void {
    const root = workspaceRoot();
    const item = this.buildContextItem(kind, root);
    if (!item) {
      this.notice = { tone: 'muted', message: `Nothing to attach for "${kind}".` };
      void this.postState();
      return;
    }
    const duplicate = this.contextItems.findIndex(
      (existing) => existing.kind === item.kind && existing.label === item.label,
    );
    if (duplicate >= 0) this.contextItems.splice(duplicate, 1);
    this.contextItems.push(item);
    this.contextItems = this.contextItems.slice(-MAX_CONTEXT_ITEMS);
    this.notice = null;
    void this.postState();
  }

  private buildContextItem(kind: ContextItem['kind'], root: string | null): ContextItem | null {
    const id = `${kind}-${Date.now().toString(36)}`;
    if (kind === 'selection') {
      const selection = activeSelection();
      if (!selection) return null;
      return {
        id,
        kind,
        label: `${selection.path}:${selection.startLine}-${selection.endLine}`,
        detail: `\`\`\`${selection.language}\n${selection.text.slice(0, 6000)}\n\`\`\``,
      };
    }
    if (kind === 'file') {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return null;
      const relative = root ? toRelative(root, editor.document.uri.fsPath) : editor.document.fileName;
      return {
        id,
        kind,
        label: relative,
        detail: `Open file, ${editor.document.lineCount} lines, language ${editor.document.languageId}. Read it with read_file if you need its contents.`,
      };
    }
    if (kind === 'problems') {
      const text = diagnosticsText('', 25);
      return { id, kind, label: 'Workspace problems', detail: text };
    }
    return null;
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
      case 'refresh':
        await this.postState();
        return;
      case 'send':
        await this.send(String(message.text || ''));
        return;
      case 'stop':
        this.controller?.abort();
        if (this.runningSessionId) this.abortSubagents(this.runningSessionId);
        return;
      case 'newChat':
      case 'newSession':
        this.newChat();
        return;
      case 'selectSession':
        this.selectSession(String(message.sessionId || ''));
        return;
      case 'deleteSession':
        await this.deleteSession(String(message.sessionId || ''));
        return;
      case 'renameSession':
        await this.renameSession(String(message.sessionId || ''), String(message.title || ''));
        return;
      case 'handoff':
        await this.handoff();
        return;
      case 'openDesktop':
        await vscode.commands.executeCommand('him.openDesktop');
        return;
      case 'openConfig':
        await vscode.commands.executeCommand('him.openConfig');
        return;
      case 'openSettings':
        await vscode.commands.executeCommand('him.openSettings');
        return;
      case 'selectModel': {
        const next =
          message.providerId && message.modelId
            ? { providerId: message.providerId, modelId: message.modelId }
            : null;
        const settings = readSettings();
        const runtime = await resolveHimRuntime(
          settings.configPath,
          settings.apiKey,
          settings.standalone,
        );
        if (
          next &&
          !runtime?.config.providers
            .find((provider) => provider.id === next.providerId)
            ?.models.some((model) => model.id === next.modelId && model.enabled)
        ) {
          this.notice = { tone: 'error', message: 'That model is not enabled in HIM+.' };
          await this.postState();
          return;
        }
        this.selectedModel = next;
        await this.context.workspaceState.update(SELECTED_MODEL_KEY, next);
        await this.postState();
        return;
      }
      case 'toggleFim': {
        const config = vscode.workspace.getConfiguration('him');
        await config.update(
          'autocomplete.enabled',
          !config.get<boolean>('autocomplete.enabled', true),
          vscode.ConfigurationTarget.Global,
        );
        await this.postState();
        return;
      }
      case 'toggleFimInApp':
        await vscode.commands.executeCommand('him.toggleFim');
        await this.postState();
        return;
      case 'reloadConfig':
        resetHimRuntimeCache();
        await this.postState();
        return;
      case 'attach':
        this.attach(message.kind);
        return;
      case 'removeContext':
        this.contextItems = this.contextItems.filter((item) => item.id !== message.id);
        await this.postState();
        return;
      case 'clearContext':
        this.contextItems = [];
        await this.postState();
        return;
      case 'applyEdit': {
        const result = await this.proposals.apply(message.id);
        if (!result.ok) {
          this.notice = { tone: 'error', message: result.reason || 'Could not apply that change.' };
        } else {
          this.notice = { tone: 'info', message: 'Applied. Review the file and save when you are happy.' };
        }
        await this.postState();
        return;
      }
      case 'discardEdit':
        this.proposals.discard(message.id);
        return;
      case 'previewEdit':
        await this.proposals.preview(message.id);
        return;
      case 'openFile':
        try {
          await openFileAt(message.path, message.line || 0);
        } catch (error) {
          this.notice = {
            tone: 'error',
            message: error instanceof Error ? error.message : String(error),
          };
          await this.postState();
        }
        return;
      case 'copyCode':
        await vscode.env.clipboard.writeText(message.code || '');
        return;
      case 'copyText':
        await vscode.env.clipboard.writeText(message.text || '');
        return;
      case 'insertCode': {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          this.notice = { tone: 'muted', message: 'Open a file to insert code into.' };
          await this.postState();
          return;
        }
        await editor.edit((builder) => {
          if (editor.selection.isEmpty) builder.insert(editor.selection.active, message.code);
          else builder.replace(editor.selection, message.code);
        });
        return;
      }
      case 'saveProvider':
        await saveStandaloneProvider({
          baseUrl: message.baseUrl,
          apiKey: message.apiKey,
          model: message.model,
          name: message.name,
        });
        resetHimRuntimeCache();
        this.notice = { tone: 'info', message: 'Provider saved to your HIM+ settings.' };
        await this.postState();
        return;
      default:
        return;
    }
  }

  /** Sends a prompt, streaming the answer into the panel as it arrives. */
  async send(text: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt || this.running) return;
    const settings = readSettings();
    const runtime = await resolveHimRuntime(
      settings.configPath,
      settings.apiKey,
      settings.standalone,
    );
    const model = runtime ? resolveHimModel(runtime.config, this.selectedModel, 'primary') : null;
    if (runtime?.keyError) {
      this.notice = { tone: 'error', message: runtime.keyError };
      await this.postState();
      return;
    }
    if (!runtime || !model) {
      this.notice = {
        tone: 'error',
        message: 'No HIM+ model is configured. Connect a provider below or in the HIM+ settings.',
      };
      await this.postState();
      return;
    }

    this.notice = null;
    const session = this.activeSession;
    const sessionId = session.id;
    const priorHistory = session.history.slice();
    const attached = this.contextItems.slice();
    session.history.push({ role: 'user', content: prompt });
    session.history = session.history.slice(-30);
    if (session.title === 'New chat') session.title = deriveTitle(session.history);
    session.updatedAt = Date.now();
    this.contextItems = [];
    await this.persistSessions();
    this.running = true;
    this.runningSessionId = sessionId;
    this.controller = new AbortController();
    const streamId = `stream-${Date.now().toString(36)}`;
    this.post({ type: 'reset-progress' });
    void this.postState();

    const toolContext: AgentToolContext = {
      spawnSubagent: (task, label) => this.startSubagent(sessionId, task, label),
      listSubagents: () => this.listSubagents(sessionId),
      proposeEdit: async (proposal) => {
        const result = await this.proposals.propose(sessionId, proposal);
        if (!result.ok) return `Rejected: ${result.reason}`;
        const edit = result.edit;
        return (
          `Proposed an edit to ${edit.path} (+${edit.added} / -${edit.removed}). ` +
          'It is shown in the chat panel as a diff with Apply and Discard buttons; ' +
          'the user decides. Do not describe it as applied.'
        );
      },
    };

    let roundText = '';
    let streamOpen = false;
    const flushRound = async (): Promise<void> => {
      const text = roundText.trim();
      roundText = '';
      if (!text) return;
      session.history.push({ role: 'assistant', content: text });
      session.history = session.history.slice(-30);
      session.updatedAt = Date.now();
      await this.persistSessions();
    };

    try {
      const answer = await runHimAgent({
        prompt: prompt + contextBlock(attached),
        history: priorHistory,
        modelRef: this.selectedModel,
        signal: this.controller.signal,
        context: toolContext,
        stream: settings.stream,
        systemPrompt: settings.systemPrompt,
        configPath: settings.configPath,
        apiKey: settings.apiKey,
        standalone: settings.standalone,
        onEvent: (event) => {
          if (event.type === 'delta') {
            roundText += event.text;
            if (!streamOpen) {
              streamOpen = true;
              this.post({ type: 'stream-start', id: streamId });
            }
            this.post({ type: 'stream-delta', id: streamId, text: event.text });
            return;
          }
          if (event.type === 'tool') {
            if (streamOpen) {
              this.post({ type: 'stream-end', id: streamId });
              streamOpen = false;
            }
            void flushRound();
            this.post({
              type: 'tool',
              name: event.name,
              detail: event.detail,
              status: event.status,
            });
          }
        },
      });
      if (streamOpen) {
        this.post({ type: 'stream-end', id: streamId });
        streamOpen = false;
      }
      roundText = '';
      session.history.push({ role: 'assistant', content: answer });
      session.history = session.history.slice(-30);
      session.updatedAt = Date.now();
      await this.persistSessions();
    } catch (error) {
      if (streamOpen) this.post({ type: 'stream-end', id: streamId });
      if ((error as Error)?.name === 'AbortError') {
        this.notice = { tone: 'muted', message: 'Stopped.' };
      } else {
        const message = error instanceof Error ? error.message : String(error);
        this.output.appendLine(`[agent] ${message}`);
        this.notice = { tone: 'error', message };
      }
    } finally {
      this.running = false;
      this.runningSessionId = null;
      this.controller = null;
      await this.postState();
    }
  }

  private startSubagent(sessionId: string, task: string, label?: string): string {
    const session = findSession(this.sessions, sessionId);
    if (!session) return 'That session no longer exists.';
    const active = this.subagents.filter(
      (run) => run.sessionId === sessionId && run.status === 'running',
    );
    if (active.length >= 3) {
      return 'Subagent limit reached (3 running). Wait for one to finish or use list_subagents.';
    }
    const id = `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const cleanLabel = (label || task).trim().slice(0, 60) || 'subagent';
    const run: SubagentRunInfo & { sessionId: string } = {
      id,
      label: cleanLabel,
      status: 'running',
      startedAt: Date.now(),
      sessionId,
    };
    this.subagents.push(run);
    const controller = new AbortController();
    this.subagentControllers.set(id, controller);
    void this.postState();
    const settings = readSettings();
    void runHimAgent({
      prompt: subagentTaskPrompt(task, cleanLabel),
      history: [],
      modelRef: this.selectedModel,
      signal: controller.signal,
      onEvent: () => undefined,
      stream: false,
      configPath: settings.configPath,
      apiKey: settings.apiKey,
      standalone: settings.standalone,
    })
      .then((result) => {
        run.status = 'done';
        run.result = result;
        session.history.push({ role: 'assistant', content: subagentReport(cleanLabel, result) });
        session.history = session.history.slice(-30);
        session.updatedAt = Date.now();
        this.output.appendLine(`[subagent ${id}] done`);
        void this.persistSessions();
      })
      .catch((error) => {
        if ((error as Error)?.name === 'AbortError') {
          run.status = 'error';
          run.error = 'cancelled';
        } else {
          run.status = 'error';
          run.error = error instanceof Error ? error.message : String(error);
          session.history.push({
            role: 'assistant',
            content: `**Background subagent “${cleanLabel}” failed**\n\n${run.error}`,
          });
          session.history = session.history.slice(-30);
          void this.persistSessions();
        }
        this.output.appendLine(`[subagent ${id}] ${run.error}`);
      })
      .finally(() => {
        this.subagentControllers.delete(id);
        void this.postState();
      });
    return `Started subagent ${id} (“${cleanLabel}”) in the background. Its result will be posted into this chat; use list_subagents to check status.`;
  }

  private listSubagents(sessionId: string): string {
    return describeSubagents(this.subagents.filter((run) => run.sessionId === sessionId));
  }

  private abortSubagents(sessionId: string): void {
    for (const run of this.subagents) {
      if (run.sessionId !== sessionId || run.status !== 'running') continue;
      this.subagentControllers.get(run.id)?.abort();
    }
  }

  private async postState(): Promise<void> {
    if (!this.view) return;
    const settings = readSettings();
    const runtime = await resolveHimRuntime(
      settings.configPath,
      settings.apiKey,
      settings.standalone,
    );
    const config = runtime?.config ?? null;
    const model = config ? resolveHimModel(config, this.selectedModel, 'primary') : null;
    const fimState = readFimState(defaultHimConfigPath(settings.configPath));
    const models: ModelChoice[] = config
      ? config.providers.flatMap((provider) =>
          provider.models
            .filter((entry) => entry.enabled)
            .map((entry) => ({
              providerId: provider.id,
              modelId: entry.id,
              provider: provider.name,
            })),
        )
      : [];
    const enabledModels = models.length;
    const active = this.activeSession;

    const state: ChatState = {
      messages: active.history,
      sessions: this.sessions.map((session) => ({
        id: session.id,
        title: session.title,
        updatedAt: session.updatedAt,
        messageCount: session.history.length,
      })),
      activeSessionId: this.activeSessionId,
      subagents: this.subagents
        .filter((run) => run.sessionId === this.activeSessionId)
        .map((run) => ({
          id: run.id,
          label: run.label,
          status: run.status,
          error: run.error,
          startedAt: run.startedAt,
        })),
      running: this.running && this.runningSessionId === this.activeSessionId,
      model: model?.label || '',
      models,
      selectedModel: this.selectedModel,
      enabledModels,
      fimEnabled: settings.autocomplete,
      fimAppEnabled: runtime?.standalone ? null : fimState.found ? fimState.enabled : null,
      fimMode: fimState.mode,
      fimModel: fimState.model,
      workspace: workspaceRoot() || '',
      notice: this.notice,
      configPath: defaultHimConfigPath(settings.configPath),
      configError: runtime?.keyError
        ? runtime.keyError
        : config
          ? model
            ? ''
            : 'No enabled HIM+ model. Enable a provider/model in the HIM+ settings.'
          : '',
      standalone: Boolean(runtime?.standalone),
      needsSetup: !model,
      streaming: settings.stream,
      context: this.contextItems,
      edits: this.proposals.list(this.activeSessionId),
      maxSessions: MAX_SESSIONS,
    };
    this.post({ type: 'state', state });
  }

  private html(webview: vscode.Webview): string {
    const nonce = crypto.randomBytes(16).toString('base64');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js'));
    const style = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'webview.css'),
    );
    const codicons = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'codicons', 'codicon.css'),
    );
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      `img-src ${webview.cspSource} data:`,
      `font-src ${webview.cspSource}`,
    ].join('; ');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="${codicons}" />
<link rel="stylesheet" href="${style}" />
<title>HIM+</title>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
