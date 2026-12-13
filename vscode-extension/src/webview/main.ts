import { escapeHtml, renderMarkdown } from '../shared/markdown';
import type {
  ChatState,
  ContextItem,
  HostMessage,
  PendingEditView,
  WebviewMessage,
} from '../shared/protocol';

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

const app = document.getElementById('app') as HTMLDivElement;

let state: ChatState = {
  messages: [],
  sessions: [],
  activeSessionId: '',
  subagents: [],
  running: false,
  model: '',
  models: [],
  selectedModel: null,
  enabledModels: 0,
  fimEnabled: true,
  fimAppEnabled: null,
  fimMode: 'chat',
  fimModel: '',
  workspace: '',
  notice: null,
  configPath: '',
  configError: '',
  standalone: false,
  needsSetup: false,
  streaming: true,
  context: [],
  edits: [],
  maxSessions: 20,
};

let draft = '';
let streamActive = false;
let tools: Array<{ name: string; detail: string; status: string }> = [];
let stepsOpen = true;
let stepsPinned = false;
let modelMenuOpen = false;
let modelQuery = '';
let menuOpen = false;
let renaming = false;

const icon = (name: string, extra = ''): string =>
  `<i class="codicon codicon-${name}${extra ? ` ${extra}` : ''}" aria-hidden="true"></i>`;

function send(message: WebviewMessage): void {
  vscode.postMessage(message);
}

/** `anthropic/claude-sonnet-4` → `claude-sonnet-4`; the vendor prefix stays in the tooltip. */
function shortModel(id: string): string {
  const slash = id.lastIndexOf('/');
  return slash > 0 ? id.slice(slash + 1) : id;
}

function modelInfo(): { provider: string; id: string; label: string } {
  const selected = state.selectedModel
    ? state.models.find(
        (model) =>
          model.providerId === state.selectedModel?.providerId &&
          model.modelId === state.selectedModel?.modelId,
      )
    : null;
  const parts = (state.model || '').split(' · ');
  const provider = selected
    ? selected.provider
    : parts.length > 1
      ? parts[0]
      : state.standalone
        ? 'HIM+ settings'
        : 'No provider';
  const id = selected
    ? selected.modelId
    : parts.length > 1
      ? parts.slice(1).join(' · ')
      : state.configError || state.needsSetup
        ? 'Connect a model'
        : 'No model';
  return { provider, id, label: shortModel(id) };
}

function completionsOn(): boolean {
  return state.fimEnabled && state.fimAppEnabled !== false;
}

/* ------------------------------------------------------------------ markup */

function menuHtml(): string {
  const item = (
    action: string,
    glyph: string,
    label: string,
    disabled = false,
    value = '',
  ): string =>
    `<button class="menu-item" role="menuitem" data-action="${action}" ${
      disabled ? 'disabled' : ''
    }>${icon(glyph)}<span class="menu-label">${label}</span>${
      value ? `<span class="menu-value">${value}</span>` : ''
    }</button>`;
  return `
  <div class="menu-backdrop" data-action="close-menu"></div>
  <div class="menu" role="menu">
    ${item('new-session', 'add', 'New chat', state.sessions.length >= state.maxSessions)}
    ${item('rename-session', 'edit', 'Rename chat')}
    ${item('delete-session', 'trash', 'Delete chat', state.sessions.length <= 1)}
    ${item('handoff', 'share', 'Hand off to review agent', state.running)}
    <div class="menu-separator"></div>
    ${item('toggle-fim', completionsOn() ? 'check' : 'blank', 'Inline completions', false, completionsOn() ? 'On' : 'Off')}
    <div class="menu-separator"></div>
    ${item('open-settings', 'settings-gear', 'Settings')}
    ${item('open-config', 'json', 'Open configuration file')}
    ${item('open-desktop', 'link-external', 'Open HIM+ desktop app')}
    ${item('reload-config', 'refresh', 'Reload configuration')}
  </div>`;
}

function toolbarHtml(): string {
  if (renaming) {
    return `
    <div class="toolbar">
      <input class="session-rename" id="renameInput" value="${escapeHtml(
        state.sessions.find((session) => session.id === state.activeSessionId)?.title || '',
      )}" maxlength="60" />
      <button class="icon-btn" data-action="commit-rename" title="Save name">${icon('check')}</button>
    </div>`;
  }
  const options = state.sessions
    .map(
      (session) =>
        `<option value="${escapeHtml(session.id)}" ${
          session.id === state.activeSessionId ? 'selected' : ''
        }>${escapeHtml(session.title || 'New chat')}</option>`,
    )
    .join('');
  return `
  <div class="toolbar">
    <select class="session-select" data-action="select-session" title="Active chat">${options}</select>
    <button class="icon-btn" data-action="new-session" title="New chat" ${
      state.sessions.length >= state.maxSessions ? 'disabled' : ''
    }>${icon('add')}</button>
    <button class="icon-btn" data-action="toggle-menu" title="More actions" aria-haspopup="menu">${icon('ellipsis')}</button>
    ${menuOpen ? menuHtml() : ''}
  </div>`;
}

function chipsHtml(): string {
  if (!state.context.length) return '<div class="chips"></div>';
  const chips = state.context
    .map(
      (item: ContextItem) => `
      <span class="ctx" title="${escapeHtml(item.detail.slice(0, 200))}">
        ${icon('file')}<span>${escapeHtml(item.label)}</span>
        <button data-action="remove-context" data-id="${escapeHtml(item.id)}" title="Remove">${icon('close')}</button>
      </span>`,
    )
    .join('');
  return `<div class="chips">${chips}</div>`;
}

function setupHtml(): string {
  return `
  <div class="setup">
    <h2>Connect a model</h2>
    <p>HIM+ needs an OpenAI-compatible provider. Add one here, or launch the HIM+ desktop app once so it writes its own <code>config.json</code>.</p>
    <label>Base URL<input id="setupBaseUrl" placeholder="https://api.example.com/v1" spellcheck="false" /></label>
    <label>API key<input id="setupApiKey" type="password" placeholder="sk-…" spellcheck="false" /></label>
    <label>Model<input id="setupModel" placeholder="gpt-4o-mini" spellcheck="false" /></label>
    <label>Display name (optional)<input id="setupName" placeholder="My provider" spellcheck="false" /></label>
    <button class="primary" data-action="save-provider">Connect</button>
    <p class="hint">Saved to your VS Code settings as <code>him.provider.*</code>. The desktop app's config is used instead whenever it has an enabled model.</p>
  </div>`;
}

function emptyHtml(): string {
  const suggestions = [
    ['Map this workspace', 'Map this workspace: list the important files and what each one is for.'],
    ['Explain the active file', 'Explain the active file and point out likely bugs.'],
    ['Find a failure', 'Find the most likely cause of the current build or test failure.'],
    ['Review my changes', 'Review the uncommitted changes in this workspace and propose fixes.'],
  ];
  return `
  <div class="empty">
    <p class="empty-title">Ask about this workspace</p>
    <p class="empty-sub">HIM+ reads files, searches code and proposes edits you can review as diffs.</p>
    <div class="commands">
      ${suggestions
        .map(
          ([label, prompt]) =>
            `<button class="command" data-action="suggest" data-prompt="${escapeHtml(prompt)}">${escapeHtml(label)}</button>`,
        )
        .join('')}
    </div>
  </div>`;
}

function diffHtml(edit: PendingEditView): string {
  const rows = edit.diff
    .map((line) => {
      if (line.type === 'hunk') {
        return `<div class="diff-line hunk"><span class="gutter"></span><span class="sign"></span><span class="code">${escapeHtml(line.text)}</span></div>`;
      }
      const sign = line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' ';
      const gutter = line.type === 'del' ? line.oldLine : line.newLine;
      return `<div class="diff-line ${line.type}"><span class="gutter">${gutter ?? ''}</span><span class="sign">${sign}</span><span class="code">${escapeHtml(line.text) || ' '}</span></div>`;
    })
    .join('');
  return `<div class="diff">${rows}</div>`;
}

function editCardHtml(edit: PendingEditView): string {
  const actions =
    edit.status === 'pending'
      ? `<div class="edit-actions">
           <button class="primary" data-action="apply-edit" data-id="${escapeHtml(edit.id)}">Apply</button>
           <button data-action="preview-edit" data-id="${escapeHtml(edit.id)}">Open diff</button>
           <button data-action="discard-edit" data-id="${escapeHtml(edit.id)}">Discard</button>
         </div>`
      : `<div class="edit-status ${edit.status}">${
          edit.status === 'applied'
            ? 'Applied'
            : edit.status === 'discarded'
              ? 'Discarded'
              : `Failed — ${escapeHtml(edit.error || 'the file changed')}`
        }</div>`;
  return `
  <div class="edit-card ${edit.status}">
    <div class="edit-head">
      <span class="edit-path">${escapeHtml(edit.path)}${edit.isNewFile ? ' <em>new file</em>' : ''}</span>
      <span class="edit-stats"><span class="add">+${edit.added}</span> <span class="del">−${edit.removed}</span></span>
    </div>
    ${edit.explanation ? `<div class="edit-why">${escapeHtml(edit.explanation)}</div>` : ''}
    ${diffHtml(edit)}
    ${actions}
  </div>`;
}

function messagesHtml(): string {
  const parts: string[] = [];
  state.messages.forEach((message, index) => {
    if (message.role === 'user') {
      parts.push(
        `<div class="row user"><div class="content">${escapeHtml(message.content).replace(/\n/g, '<br />')}</div></div>`,
      );
      return;
    }
    parts.push(`
      <div class="row assistant">
        <div class="content">${renderMarkdown(message.content)}</div>
        <div class="row-actions">
          <button class="icon-btn" data-action="copy-message" data-index="${index}" title="Copy response">${icon('copy')}</button>
        </div>
      </div>`);
  });

  if (state.edits.length) {
    parts.push(`<div class="edits">${state.edits.map(editCardHtml).join('')}</div>`);
  }

  if (streamActive && draft) {
    parts.push(`
      <div class="row assistant streaming">
        <div class="content" id="draft">${renderMarkdown(draft)}</div>
      </div>`);
  } else if (state.running) {
    parts.push(
      `<div class="thinking">${icon('loading', 'codicon-modifier-spin')}<span>Working</span></div>`,
    );
  }

  return parts.join('');
}

function stepsHtml(): string {
  if (!tools.length) return '';
  const running = tools.some((tool) => tool.status === 'running');
  const last = tools[tools.length - 1];
  const rows = tools
    .slice(-12)
    .map((tool) => {
      const glyph =
        tool.status === 'running'
          ? icon('loading', 'codicon-modifier-spin')
          : tool.status === 'error'
            ? icon('error')
            : icon('check');
      return `<div class="step ${tool.status}"><span class="step-glyph">${glyph}</span><span class="step-name">${escapeHtml(
        tool.name,
      )}</span><span class="step-detail">${escapeHtml(tool.detail)}</span></div>`;
    })
    .join('');
  const title = `${running ? 'Running' : 'Ran'} ${tools.length} step${tools.length === 1 ? '' : 's'}`;
  return `
  <div class="steps ${stepsOpen ? 'open' : ''}">
    <button class="steps-head" data-action="toggle-steps" title="${stepsOpen ? 'Collapse steps' : 'Expand steps'}">
      ${icon(stepsOpen ? 'chevron-down' : 'chevron-right')}
      <span class="steps-title">${title}</span>
      ${
        stepsOpen
          ? ''
          : `<span class="steps-current">${escapeHtml(last.name)} ${escapeHtml(last.detail)}</span>`
      }
    </button>
    ${stepsOpen ? `<div class="steps-body">${rows}</div>` : ''}
  </div>`;
}

function tasksHtml(): string {
  if (!state.subagents.length) return '';
  const rows = state.subagents
    .map((run) => {
      const glyph =
        run.status === 'running'
          ? icon('loading', 'codicon-modifier-spin')
          : run.status === 'error'
            ? icon('error')
            : icon('check');
      const status = run.status === 'running' ? 'Running' : run.status === 'error' ? 'Failed' : 'Done';
      const detail = run.status === 'error' && run.error ? ` — ${escapeHtml(run.error)}` : '';
      return `<div class="task ${run.status}"><span class="task-glyph">${glyph}</span><span class="task-label">${escapeHtml(
        run.label,
      )}${detail}</span><span class="task-state">${status}</span></div>`;
    })
    .join('');
  return `<div class="tasks"><div class="tasks-head">Background tasks</div>${rows}</div>`;
}

function noticeHtml(): string {
  if (state.notice?.message) {
    return `<div class="notice ${state.notice.tone}">${escapeHtml(state.notice.message)}</div>`;
  }
  if (state.configError) {
    return `<div class="notice error">${escapeHtml(state.configError)}</div>`;
  }
  return '';
}

function modelMenuHtml(): string {
  if (!modelMenuOpen) return '';
  const query = modelQuery.trim().toLowerCase();
  const matches = state.models.filter(
    (model) =>
      !query ||
      model.modelId.toLowerCase().includes(query) ||
      model.provider.toLowerCase().includes(query),
  );
  const items = matches
    .map((model) => {
      const active =
        state.selectedModel?.providerId === model.providerId &&
        state.selectedModel?.modelId === model.modelId;
      return `<button class="model-item ${active ? 'active' : ''}" data-action="choose-model" data-provider="${escapeHtml(
        model.providerId,
      )}" data-model="${escapeHtml(model.modelId)}">
        <span class="check">${active ? icon('check') : ''}</span>
        <span class="model-item-text"><span class="model-item-name">${escapeHtml(
          shortModel(model.modelId),
        )}</span><span class="model-item-provider">${escapeHtml(model.provider)}</span></span>
      </button>`;
    })
    .join('');
  return `
  <div class="menu-backdrop" data-action="close-model"></div>
  <div class="model-menu">
    <div class="model-menu-head">
      <div class="menu-label">Chat model</div>
      <input id="modelSearch" class="model-search" placeholder="Filter models" value="${escapeHtml(
        modelQuery,
      )}" spellcheck="false" />
    </div>
    <div class="model-list">
      <button class="model-item ${state.selectedModel ? '' : 'active'}" data-action="choose-model" data-provider="" data-model="">
        <span class="check">${state.selectedModel ? '' : icon('check')}</span>
        <span class="model-item-text"><span class="model-item-name">HIM+ default</span><span class="model-item-provider">Primary model from settings</span></span>
      </button>
      ${items || '<div class="model-empty">No matching models.</div>'}
    </div>
    <div class="model-foot">${state.enabledModels} enabled model${state.enabledModels === 1 ? '' : 's'}. Completions use their own model.</div>
  </div>`;
}

function composerHtml(): string {
  const blocked = state.needsSetup || Boolean(state.configError);
  const info = modelInfo();
  return `
  <div class="composer">
    <div class="input-box">
      ${chipsHtml()}
      <textarea id="prompt" rows="1" placeholder="${
        state.needsSetup ? 'Connect a model to start' : 'Ask about this workspace'
      }" spellcheck="false"></textarea>
      <div class="composer-bar">
        <button class="icon-btn" data-action="attach" data-kind="file" title="Attach the active file">${icon('file')}</button>
        <button class="icon-btn" data-action="attach" data-kind="selection" title="Attach the current selection">${icon('selection')}</button>
        <button class="icon-btn" data-action="attach" data-kind="problems" title="Attach workspace problems">${icon('warning')}</button>
        <span class="spacer"></span>
        <button class="model-chip" data-action="toggle-model" ${state.models.length ? '' : 'disabled'} title="${escapeHtml(
          `${info.provider} · ${info.id}${state.workspace ? `\n${state.workspace}` : ''}`,
        )}">
          <span class="model-name">${escapeHtml(info.label)}</span>${icon('chevron-down')}
        </button>
        <button class="send ${state.running ? 'stop' : ''}" data-action="${
          state.running ? 'stop' : 'send'
        }" title="${state.running ? 'Stop' : 'Send'}" ${blocked ? 'disabled' : ''}>
          ${state.running ? icon('stop-circle') : icon('arrow-up')}
        </button>
      </div>
    </div>
    ${modelMenuHtml()}
  </div>`;
}

function render(): void {
  const messages = document.querySelector('.messages');
  const wasAtBottom =
    !messages || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 60;
  const promptValue = (document.getElementById('prompt') as HTMLTextAreaElement | null)?.value ?? '';

  const transcript =
    state.needsSetup && !state.messages.length
      ? setupHtml()
      : state.messages.length || state.edits.length || tools.length || state.subagents.length
        ? `${messagesHtml()}${stepsHtml()}${tasksHtml()}`
        : emptyHtml();

  app.innerHTML = `
    ${toolbarHtml()}
    <div class="messages">${transcript}</div>
    ${noticeHtml()}
    ${composerHtml()}
  `;

  const prompt = document.getElementById('prompt') as HTMLTextAreaElement | null;
  if (prompt) {
    prompt.value = promptValue;
    autosize(prompt);
    if (!state.running && document.activeElement?.id !== 'prompt') prompt.focus();
  }
  const renameInput = document.getElementById('renameInput') as HTMLInputElement | null;
  if (renameInput) {
    renameInput.focus();
    renameInput.select();
  }
  const search = document.getElementById('modelSearch') as HTMLInputElement | null;
  if (search) {
    search.focus();
    const position = search.value.length;
    search.setSelectionRange(position, position);
  }
  syncSend();

  const nextMessages = document.querySelector('.messages');
  if (nextMessages && wasAtBottom) nextMessages.scrollTop = nextMessages.scrollHeight;
}

function autosize(textarea: HTMLTextAreaElement): void {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, 150)}px`;
}

/** The send button only lights up once there is something to send. */
function syncSend(): void {
  const prompt = document.getElementById('prompt') as HTMLTextAreaElement | null;
  const sendButton = document.querySelector('.send') as HTMLButtonElement | null;
  if (!prompt || !sendButton || sendButton.classList.contains('stop')) return;
  sendButton.disabled =
    !prompt.value.trim() || state.needsSetup || Boolean(state.configError);
}

function sendPrompt(text: string): void {
  const prompt = text.trim();
  if (!prompt || state.running) return;
  send({ type: 'send', text: prompt });
}

/** Swaps a button's codicon to a checkmark for a moment, then puts it back. */
function flashCheck(button: HTMLElement, restore: string): void {
  const glyph = button.querySelector('.codicon');
  if (!glyph) return;
  glyph.className = 'codicon codicon-check';
  setTimeout(() => {
    glyph.className = `codicon codicon-${restore}`;
  }, 1200);
}

/* ------------------------------------------------------------------ events */

app.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset.id || '';

  if (menuOpen && action !== 'toggle-menu' && action !== 'close-menu') {
    menuOpen = false;
    render();
  }

  switch (action) {
    case 'send':
      sendPrompt((document.getElementById('prompt') as HTMLTextAreaElement)?.value || '');
      return;
    case 'stop':
      send({ type: 'stop' });
      return;
    case 'new-session':
      send({ type: 'newSession' });
      return;
    case 'delete-session':
      send({ type: 'deleteSession', sessionId: state.activeSessionId });
      return;
    case 'rename-session':
      renaming = true;
      render();
      return;
    case 'commit-rename': {
      const value = (document.getElementById('renameInput') as HTMLInputElement)?.value || '';
      renaming = false;
      send({ type: 'renameSession', sessionId: state.activeSessionId, title: value });
      return;
    }
    case 'handoff':
      send({ type: 'handoff' });
      return;
    case 'open-config':
      send({ type: 'openConfig' });
      return;
    case 'open-settings':
      send({ type: 'openSettings' });
      return;
    case 'open-desktop':
      send({ type: 'openDesktop' });
      return;
    case 'reload-config':
      send({ type: 'reloadConfig' });
      return;
    case 'toggle-fim':
      send({ type: state.fimAppEnabled === false ? 'toggleFimInApp' : 'toggleFim' });
      return;
    case 'toggle-menu':
      menuOpen = !menuOpen;
      modelMenuOpen = false;
      render();
      return;
    case 'close-menu':
      menuOpen = false;
      render();
      return;
    case 'toggle-steps':
      stepsOpen = !stepsOpen;
      stepsPinned = true;
      render();
      return;
    case 'toggle-model':
      modelMenuOpen = !modelMenuOpen;
      modelQuery = '';
      render();
      return;
    case 'close-model':
      modelMenuOpen = false;
      render();
      return;
    case 'choose-model':
      modelMenuOpen = false;
      send({
        type: 'selectModel',
        providerId: target.dataset.provider || null,
        modelId: target.dataset.model || null,
      });
      return;
    case 'attach':
      send({ type: 'attach', kind: (target.dataset.kind as ContextItem['kind']) || 'file' });
      return;
    case 'remove-context':
      send({ type: 'removeContext', id });
      return;
    case 'suggest':
      sendPrompt(target.dataset.prompt || '');
      return;
    case 'apply-edit':
      send({ type: 'applyEdit', id });
      return;
    case 'discard-edit':
      send({ type: 'discardEdit', id });
      return;
    case 'preview-edit':
      send({ type: 'previewEdit', id });
      return;
    case 'open-file':
      send({ type: 'openFile', path: target.dataset.path || '', line: Number(target.dataset.line || 0) });
      return;
    case 'copy-message': {
      const message = state.messages[Number(target.dataset.index ?? -1)];
      if (!message) return;
      send({ type: 'copyText', text: message.content });
      flashCheck(target, 'copy');
      return;
    }
    case 'copy-code': {
      const code = target.closest('.codeblock')?.querySelector('code')?.textContent || '';
      send({ type: 'copyCode', code });
      flashCheck(target, 'copy');
      return;
    }
    case 'insert-code': {
      const code = target.closest('.codeblock')?.querySelector('code')?.textContent || '';
      send({ type: 'insertCode', code });
      return;
    }
    case 'save-provider': {
      const value = (field: string): string =>
        (document.getElementById(field) as HTMLInputElement | null)?.value || '';
      send({
        type: 'saveProvider',
        baseUrl: value('setupBaseUrl'),
        apiKey: value('setupApiKey'),
        model: value('setupModel'),
        name: value('setupName'),
      });
      return;
    }
    default:
      return;
  }
});

app.addEventListener('change', (event) => {
  const target = event.target as HTMLElement;
  if (target.dataset.action === 'select-session') {
    send({ type: 'selectSession', sessionId: (target as HTMLSelectElement).value });
  }
});

app.addEventListener('input', (event) => {
  const target = event.target as HTMLElement;
  if (target.id === 'prompt') {
    autosize(target as HTMLTextAreaElement);
    syncSend();
  }
  if (target.id === 'modelSearch') {
    modelQuery = (target as HTMLInputElement).value;
    const list = document.querySelector('.model-list');
    const menu = document.querySelector('.model-menu');
    if (list && menu) {
      const scroll = list.scrollTop;
      render();
      const nextList = document.querySelector('.model-list');
      if (nextList) nextList.scrollTop = scroll;
      const nextSearch = document.getElementById('modelSearch') as HTMLInputElement | null;
      if (nextSearch) {
        nextSearch.focus();
        nextSearch.setSelectionRange(modelQuery.length, modelQuery.length);
      }
    }
  }
});

app.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;
  if (target.id === 'prompt' && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendPrompt((target as HTMLTextAreaElement).value);
    return;
  }
  if (target.id === 'renameInput' && event.key === 'Enter') {
    event.preventDefault();
    const value = (target as HTMLInputElement).value;
    renaming = false;
    send({ type: 'renameSession', sessionId: state.activeSessionId, title: value });
    return;
  }
  if (event.key === 'Escape' && (modelMenuOpen || menuOpen)) {
    modelMenuOpen = false;
    menuOpen = false;
    render();
  }
});

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  if (!message) return;
  switch (message.type) {
    case 'state':
      state = message.state;
      if (!state.running) {
        draft = '';
        if (!stepsPinned) stepsOpen = false;
      }
      render();
      return;
    case 'stream-start':
      draft = '';
      streamActive = true;
      render();
      return;
    case 'stream-delta': {
      draft += message.text;
      streamActive = true;
      const bubble = document.getElementById('draft');
      if (bubble) {
        bubble.innerHTML = renderMarkdown(draft);
        const messages = document.querySelector('.messages');
        if (messages) messages.scrollTop = messages.scrollHeight;
      } else {
        render();
      }
      return;
    }
    case 'stream-end':
      streamActive = false;
      draft = '';
      render();
      return;
    case 'tool':
      tools.push({ name: message.name, detail: message.detail, status: message.status });
      if (!stepsPinned) stepsOpen = true;
      render();
      return;
    case 'reset-progress':
      tools = [];
      stepsOpen = true;
      stepsPinned = false;
      render();
      return;
    case 'notice':
      state.notice = { tone: message.tone, message: message.message };
      render();
      return;
    default:
      return;
  }
});

render();
send({ type: 'ready' });
