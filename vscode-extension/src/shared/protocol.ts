/**
 * The message contract between the extension host and the chat webview.
 *
 * Shared (and `vscode`-free) so both sides compile against one definition and a
 * renamed field fails the build instead of failing silently at runtime.
 */

import type { DiffLine } from './edits';
import type { SessionMessage, SubagentRunInfo } from '../sessions';

export interface ModelChoice {
  providerId: string;
  modelId: string;
  provider: string;
}

export interface ModelRef {
  providerId: string;
  modelId: string;
}

export interface ContextItem {
  id: string;
  kind: 'file' | 'selection' | 'problems' | 'terminal';
  label: string;
  detail: string;
}

export type EditStatus = 'pending' | 'applied' | 'discarded' | 'failed';

export interface PendingEditView {
  id: string;
  path: string;
  explanation: string;
  status: EditStatus;
  added: number;
  removed: number;
  isNewFile: boolean;
  diff: DiffLine[];
  error?: string;
}

export interface SessionView {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
}

export interface Notice {
  tone: 'error' | 'muted' | 'info';
  message: string;
}

export interface ChatState {
  messages: SessionMessage[];
  sessions: SessionView[];
  activeSessionId: string;
  subagents: Array<Pick<SubagentRunInfo, 'id' | 'label' | 'status' | 'error' | 'startedAt'>>;
  running: boolean;
  model: string;
  models: ModelChoice[];
  selectedModel: ModelRef | null;
  enabledModels: number;
  fimEnabled: boolean;
  fimAppEnabled: boolean | null;
  fimMode: string;
  fimModel: string;
  workspace: string;
  notice: Notice | null;
  configPath: string;
  configError: string;
  /** True when HIM+ is running from `him.provider.*` settings instead of config.json. */
  standalone: boolean;
  /** No usable provider at all — the panel offers the setup form. */
  needsSetup: boolean;
  streaming: boolean;
  context: ContextItem[];
  edits: PendingEditView[];
  maxSessions: number;
}

export type HostMessage =
  | { type: 'state'; state: ChatState }
  | { type: 'stream-start'; id: string }
  | { type: 'stream-delta'; id: string; text: string }
  | { type: 'stream-end'; id: string }
  | { type: 'tool'; name: string; detail: string; status: 'running' | 'done' | 'error' }
  | { type: 'reset-progress' }
  | { type: 'notice'; tone: Notice['tone']; message: string };

export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'send'; text: string }
  | { type: 'stop' }
  | { type: 'newChat' }
  | { type: 'newSession' }
  | { type: 'selectSession'; sessionId: string }
  | { type: 'deleteSession'; sessionId: string }
  | { type: 'renameSession'; sessionId: string; title: string }
  | { type: 'handoff' }
  | { type: 'refresh' }
  | { type: 'openDesktop' }
  | { type: 'openConfig' }
  | { type: 'openSettings' }
  | { type: 'selectModel'; providerId: string | null; modelId: string | null }
  | { type: 'toggleFim' }
  | { type: 'toggleFimInApp' }
  | { type: 'reloadConfig' }
  | { type: 'attach'; kind: ContextItem['kind'] }
  | { type: 'removeContext'; id: string }
  | { type: 'clearContext' }
  | { type: 'applyEdit'; id: string }
  | { type: 'discardEdit'; id: string }
  | { type: 'previewEdit'; id: string }
  | { type: 'openFile'; path: string; line?: number }
  | { type: 'copyCode'; code: string }
  | { type: 'copyText'; text: string }
  | { type: 'insertCode'; code: string }
  | { type: 'saveProvider'; baseUrl: string; apiKey: string; model: string; name: string };
