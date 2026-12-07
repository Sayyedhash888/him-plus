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
let modelMenuOpen = false;
let modelQuery = '';
let renaming = false;

const ICON = {
  mark: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M3 3h3.4v18H3zM6.4 10.2h4.8v3.4H6.4zM10.4 3h6.6v18h-6.6zM12.7 5.1h2v6.2h-2zM11.2 7.7h5v2.1h-5z"/></svg>',
  send: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  stop: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  plus: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 7h12M9 7V5h6v2M8 7l1 12h6l1-12"/></svg>',
  handoff: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M9 7h8v8"/></svg>',
  gear: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>',
  chevron: '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6"/></svg>',
  file: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
};

function send(message: WebviewMessage): void {
  vscode.postMessage(message);
}

function shortPath(value: string): string {
  if (!value) return 'No workspace';
  const parts = value.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-3).join('/')}` : value;
}

/* ------------------------------------------------------------------ markup */

function headHtml(): string {
  const selected = state.selectedModel
    ? state.models.find(
        (model) =>
          model.providerId === state.selectedModel?.providerId &&
          model.modelId === state.selectedModel?.modelId,
      )
    : null;
  const labelParts = (state.model || '').split(' · ');
  const provider = selected
    ? selected.provider
    : labelParts.length > 1
      ? labelParts[0]
      : state.standalone
        ? 'HIM+ settings'
        : 'No provider';
  const model = selected
    ? selected.modelId
    : labelParts.length > 1
      ? labelParts.slice(1).join(' · ')
      : state.configError || state.needsSetup
        ? 'Connect a model'
        : 'No model';
  const appOff = state.fimAppEnabled === false;

  return `
  <header class="head">
    <div class="brand">
      <div class="mark">${ICON.mark}</div>
      <div class="brand-text">
        <div class="brand-title">HIM+</div>
        <div class="brand-kicker">${state.standalone ? 'Settings provider' : 'HIM+ Code · agent'}</div>
      </div>
      <button class="icon-btn" data-action="open-config" title="Open HIM+ configuration">${ICON.gear}</button>
    </div>
    <div class="workspace" title="${escapeHtml(state.workspace)}">${escapeHtml(shortPath(state.workspace))}</div>
    <div class="meta">
      <button class="model-button" data-action="toggle-model" ${state.models.length ? '' : 'disabled'} title="${escapeHtml(state.configError || state.model || 'Choose chat model')}">
        <span class="model-text">
          <span class="model-provider">${escapeHtml(provider)}</span>
          <span class="model-name">${escapeHtml(model)}</span>
        </span>
        <span class="chevron">${ICON.chevron}</span>
      </button>
      <button class="chip fim ${state.fimEnabled && !appOff ? 'on' : ''} ${appOff ? 'warn' : ''}" data-action="toggle-fim" title="${
        appOff
          ? 'Autocomplete is disabled in the HIM+ desktop app config. Click to enable it.'
          : `Autocomplete mode: ${state.fimMode === 'fim' ? 'native FIM' : 'chat fallback'}${
              state.fimModel ? ` · ${escapeHtml(state.fimModel)}` : ''
            }. Click to toggle.`
      }">FIM ${state.fimEnabled && !appOff ? 'on' : 'off'}</button>
    </div>
  </header>`;
}

function sessionBarHtml(): string {
  if (renaming) {
    return `
    <div class="sessionbar">
      <input class="session-rename" id="renameInput" value="${escapeHtml(
        state.sessions.find((session) => session.id === state.activeSessionId)?.title || '',
      )}" maxlength="60" />
      <button class="session-btn" data-action="commit-rename" title="Save name">✓</button>
    </div>`;
  }
  const options = state.sessions
    .map(
      (session) =>
        `<option value="${escapeHtml(session.id)}" ${
          session.id === state.activeSessionId ? 'selected' : ''
        }>${escapeHtml(session.title || 'New chat')} · ${session.messageCount}</option>`,
    )
    .join('');
  return `
  <div class="sessionbar">
    <select class="session-select" data-action="select-session" title="Active agent session">${options}</select>
    <button class="session-btn" data-action="new-session" title="New session" ${
      state.sessions.length >= state.maxSessions ? 'disabled' : ''
    }>${ICON.plus}</button>
    <button class="session-btn" data-action="rename-session" title="Rename session">✎</button>
    <button class="session-btn" data-action="delete-session" title="Delete this session" ${
      state.sessions.length <= 1 ? 'disabled' : ''
    }>${ICON.trash}</button>
    <button class="session-btn handoff" data-action="handoff" title="Hand this conversation to a review agent" ${
      state.running ? 'disabled' : ''
    }>${ICON.handoff}</button>
  </div>`;
}

function contextBarHtml(): string {
  const chips = state.context
    .map(
      (item: ContextItem) => `
      <span class="ctx-chip" title="${escapeHtml(item.detail.slice(0, 200))}">
        ${ICON.file}<span>${escapeHtml(item.label)}</span>
        <button data-action="remove-context" data-id="${escapeHtml(item.id)}" title="Remove">×</button>
      </span>`,
    )
    .join('');
  return `
  <div class="contextbar">
    ${chips}
    <span class="ctx-add">
      <button data-action="attach" data-kind="file" title="Attach the active file">File</button>
      <button data-action="attach" data-kind="selection" title="Attach the current selection">Selection</button>
      <button data-action="attach" data-kind="problems" title="Attach workspace problems">Problems</button>
    </span>
  </div>`;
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
    <div class="art">${ICON.mark}</div>
    <h2>Mission Control</h2>
    <p>Ask about this workspace. HIM+ reads files, searches code, runs background helpers and proposes edits you can review as diffs.</p>
    <div class="suggestions">
      ${suggestions
        .map(
          ([label, prompt]) =>
            `<button class="suggestion" data-action="suggest" data-prompt="${escapeHtml(prompt)}">${escapeHtml(label)}</button>`,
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
  for (const message of state.messages) {
    const isUser = message.role === 'user';
    parts.push(`
      <div class="row ${isUser ? 'user' : 'assistant'}">
        <div class="who">${isUser ? 'You' : 'HIM+'}</div>
        <div class="bubble">${
          isUser
            ? escapeHtml(message.content).replace(/\n/g, '<br />')
            : renderMarkdown(message.content)
        }</div>
      </div>`);
  }

  if (state.edits.length) {
    parts.push(`<div class="edits">${state.edits.map(editCardHtml).join('')}</div>`);
  }

  if (streamActive && draft) {
    parts.push(`
      <div class="row assistant streaming">
        <div class="who">HIM+</div>
        <div class="bubble" id="draft">${renderMarkdown(draft)}</div>
      </div>`);
  } else if (state.running) {
    parts.push(`
      <div class="thinking"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span>working</span></div>`);
  }

  if (state.subagents.length) {
    parts.push(
      `<div class="subagents">${state.subagents
        .map(
          (run) =>
            `<div class="subagent ${run.status}"><span class="badge">${
              run.status === 'running' ? 'bg' : run.status
            }</span><span>${escapeHtml(run.label)}${
              run.status === 'error' && run.error ? ` · ${escapeHtml(run.error)}` : ''
            }</span></div>`,
        )
        .join('')}</div>`,
    );
  }

  return parts.join('');
}

function progressHtml(): string {
  if (!tools.length) return '';
  const rows = tools
    .slice(-8)
    .map((tool) => {
      const glyph = tool.status === 'running' ? '◌' : tool.status === 'error' ? '✕' : '✓';
      return `<div class="tool-line ${tool.status}"><span class="glyph">${glyph}</span><span class="name">${escapeHtml(
        tool.name,
      )}</span><span class="detail">${escapeHtml(tool.detail)}</span></div>`;
    })
    .join('');
  return `<div class="progress">${rows}</div>`;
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
        <span class="check">${active ? '✓' : ''}</span>
        <span class="model-item-text"><span class="model-item-name">${escapeHtml(
          model.modelId,
        )}</span><span class="model-item-provider">${escapeHtml(model.provider)}</span></span>
      </button>`;
    })
    .join('');
  return `
  <div class="menu-backdrop" data-action="close-model"></div>
  <div class="model-menu">
    <div class="model-menu-head">
      <div class="menu-label">Chat model</div>
      <input id="modelSearch" class="model-search" placeholder="Filter enabled models…" value="${escapeHtml(
        modelQuery,
      )}" spellcheck="false" />
    </div>
    <div class="model-list">
      <button class="model-item ${state.selectedModel ? '' : 'active'}" data-action="choose-model" data-provider="" data-model="">
        <span class="check">${state.selectedModel ? '' : '✓'}</span>
        <span class="model-item-text"><span class="model-item-name">HIM+ default</span><span class="model-item-provider">Primary model from settings</span></span>
      </button>
      ${items || '<div class="model-empty">No matching enabled models.</div>'}
    </div>
    <div class="model-foot">${state.enabledModels} enabled model(s). FIM keeps its own completion model.</div>
  </div>`;
}

function composerHtml(): string {
  const disabled = !state.running && (state.needsSetup || Boolean(state.configError));
  return `
  <div class="composer">
    <div class="input-wrap">
      <textarea id="prompt" rows="1" placeholder="${
        state.needsSetup ? 'Connect a model to start chatting…' : 'Ask HIM+ about this workspace…'
      }" spellcheck="false"></textarea>
      <button class="send ${state.running ? 'stop' : ''}" data-action="${
        state.running ? 'stop' : 'send'
      }" title="${state.running ? 'Stop' : 'Send'}" ${disabled ? 'disabled' : ''}>
        ${state.running ? ICON.stop : ICON.send}
      </button>
    </div>
    <div class="footer">
      <button class="link" data-action="new-chat">New chat</button>
      <button class="link" data-action="open-settings" title="Open the editor settings, filtered to HIM+">Settings</button>
      <span class="spacer"></span>
      <button class="link" data-action="open-desktop">HIM+ desktop</button>
      <button class="link" data-action="reload-config">Reload</button>
    </div>
  </div>`;
}

function render(): void {
  const messages = document.querySelector('.messages');
  const wasAtBottom = !messages || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 60;
  const promptValue = (document.getElementById('prompt') as HTMLTextAreaElement | null)?.value ?? '';

  app.innerHTML = `
    ${headHtml()}
    ${sessionBarHtml()}
    ${contextBarHtml()}
    <div class="messages">${state.needsSetup && !state.messages.length ? setupHtml() : state.messages.length || state.edits.length ? messagesHtml() : emptyHtml()}</div>
    ${progressHtml()}
    ${noticeHtml()}
    ${composerHtml()}
    ${modelMenuHtml()}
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

  const nextMessages = document.querySelector('.messages');
  if (nextMessages && wasAtBottom) nextMessages.scrollTop = nextMessages.scrollHeight;
}

function autosize(textarea: HTMLTextAreaElement): void {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, 150)}px`;
}

function sendPrompt(text: string): void {
  const prompt = text.trim();
  if (!prompt || state.running) return;
  send({ type: 'send', text: prompt });
}

/* ------------------------------------------------------------------ events */

app.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset.id || '';

  switch (action) {
    case 'send':
      sendPrompt((document.getElementById('prompt') as HTMLTextAreaElement)?.value || '');
      return;
    case 'stop':
      send({ type: 'stop' });
      return;
    case 'new-chat':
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
    case 'copy-code': {
      const code = target.closest('.codeblock')?.querySelector('code')?.textContent || '';
      send({ type: 'copyCode', code });
      const original = target.textContent;
      target.textContent = 'Copied';
      setTimeout(() => {
        target.textContent = original;
      }, 1200);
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
  if (target.id === 'prompt') autosize(target as HTMLTextAreaElement);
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
  if (event.key === 'Escape' && modelMenuOpen) {
    modelMenuOpen = false;
    render();
  }
});

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  if (!message) return;
  switch (message.type) {
    case 'state':
      state = message.state;
      if (!state.running) draft = '';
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
      render();
      return;
    case 'reset-progress':
      tools = [];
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
