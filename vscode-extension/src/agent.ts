import {
  chatCompletionsUrl,
  requestHeaders,
  resolveHimModel,
  resolveHimRuntime,
  type HimModelRef,
  type HimStandaloneSettings,
  type ResolvedHimModel,
} from './himConfig';
import {
  activeSelection,
  diagnosticsText,
  listWorkspaceFiles,
  readActiveFile,
  readWorkspaceFile,
  searchWorkspaceText,
  workspaceRoot,
} from './workspace';
import type { EditProposal } from './shared/edits';

export interface HimChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ApiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ApiToolCall[];
  tool_call_id?: string;
}

interface ApiToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface ApiResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: ApiToolCall[];
    };
  }>;
  error?: { message?: string } | string;
}

export type AgentEvent =
  | { type: 'tool'; name: string; detail: string; status: 'running' | 'done' | 'error' }
  | { type: 'delta'; text: string }
  | { type: 'assistant'; content: string };

/**
 * Hooks supplied by the extension host so the model can delegate work and propose
 * edits. Methods return the text shown to the model; spawning must not block.
 */
export interface AgentToolContext {
  spawnSubagent?(task: string, label?: string): string;
  listSubagents?(): string;
  /** Validates a proposed edit and queues it for the user; never writes by itself. */
  proposeEdit?(proposal: EditProposal): Promise<string>;
}

interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const FILE_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read a UTF-8 text file inside the current workspace. Pass startLine/endLine to read part of a large file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          startLine: { type: 'integer', description: 'Optional 1-based first line.' },
          endLine: { type: 'integer', description: 'Optional 1-based last line (inclusive).' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files in the current workspace.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Optional case-insensitive substring to filter file paths.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_text',
      description:
        'Search the workspace for a literal string. Returns "path:line: text" matches. Use it before reading whole files.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Literal text to find (case-insensitive).' },
          include: {
            type: 'string',
            description: 'Optional glob to restrict the search, e.g. "src/**/*.ts".',
          },
          maxResults: { type: 'integer', description: 'Optional cap (default 40, max 60).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'active_file',
      description: 'Read the file currently open in the active editor, including any selection.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_diagnostics',
      description:
        'List problems (errors and warnings) reported by language servers, optionally for one file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Optional workspace-relative file to limit to.' },
        },
      },
    },
  },
];

const EDIT_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'propose_edit',
      description:
        'Propose a change to a workspace file. The user reviews a diff and applies or discards it; nothing is written until they do. oldText must match exactly one place in the file — copy it verbatim, including indentation. Use an empty oldText only to create a new file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          oldText: { type: 'string', description: 'Exact existing text to replace.' },
          newText: { type: 'string', description: 'Replacement text.' },
          explanation: { type: 'string', description: 'One sentence shown above the diff.' },
        },
        required: ['path', 'newText'],
      },
    },
  },
];

const SUBAGENT_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'spawn_subagent',
      description:
        'Start a background helper agent on an independent read-only task (research, scan, review). Returns immediately; results are reported back into this chat when the helper finishes.',
      parameters: {
        type: 'object',
        properties: {
          task: {
            type: 'string',
            description: 'A self-contained task for the helper agent, including all context it needs.',
          },
          label: { type: 'string', description: 'Optional short label, e.g. "find TODOs".' },
        },
        required: ['task'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_subagents',
      description: 'List background helper agents and their status/results in this session.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

function toolDefinitions(context?: AgentToolContext): ToolDefinition[] {
  const tools: ToolDefinition[] = [...FILE_TOOLS];
  if (context?.proposeEdit) tools.push(...EDIT_TOOLS);
  if (context?.spawnSubagent) tools.push(...SUBAGENT_TOOLS);
  return tools;
}

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  context?: AgentToolContext,
): Promise<string> {
  if (name === 'read_file') {
    const file = typeof args.path === 'string' ? args.path : '';
    if (!file) throw new Error('read_file requires a path.');
    return readWorkspaceFile(file, {
      startLine: typeof args.startLine === 'number' ? args.startLine : undefined,
      endLine: typeof args.endLine === 'number' ? args.endLine : undefined,
    });
  }
  if (name === 'list_files') {
    return listWorkspaceFiles(typeof args.query === 'string' ? args.query : '');
  }
  if (name === 'search_text') {
    const query = typeof args.query === 'string' ? args.query : '';
    return searchWorkspaceText(
      query,
      typeof args.include === 'string' ? args.include : '',
      typeof args.maxResults === 'number' ? args.maxResults : 40,
    );
  }
  if (name === 'active_file') return readActiveFile();
  if (name === 'get_diagnostics') {
    return diagnosticsText(typeof args.path === 'string' ? args.path : '');
  }
  if (name === 'propose_edit') {
    if (!context?.proposeEdit) throw new Error('Edit proposals are not available in this context.');
    const path = typeof args.path === 'string' ? args.path : '';
    if (!path) throw new Error('propose_edit requires a path.');
    return context.proposeEdit({
      path,
      oldText: typeof args.oldText === 'string' ? args.oldText : '',
      newText: typeof args.newText === 'string' ? args.newText : '',
      explanation: typeof args.explanation === 'string' ? args.explanation : '',
    });
  }
  if (name === 'spawn_subagent') {
    if (!context?.spawnSubagent) throw new Error('Subagents are not available in this context.');
    const task = typeof args.task === 'string' ? args.task.trim() : '';
    if (!task) throw new Error('spawn_subagent requires a task.');
    const label = typeof args.label === 'string' ? args.label : undefined;
    return context.spawnSubagent(task, label);
  }
  if (name === 'list_subagents') {
    return context?.listSubagents?.() || 'Subagents are not available in this context.';
  }
  throw new Error(`Unknown tool: ${name}`);
}

function systemPrompt(
  model: ResolvedHimModel,
  context: AgentToolContext | undefined,
  extra: string,
): string {
  const root = workspaceRoot() || 'No workspace';
  const selection = activeSelection();
  const lines = [
    'You are HIM+ Agent running inside HIM+ Code, the VS Code-compatible HIM+ editor.',
    `Workspace root: ${root}`,
    selection
      ? `Active selection: ${selection.path} lines ${selection.startLine}-${selection.endLine} (${selection.language})`
      : 'Active selection: none',
    `Model: ${model.label}`,
    'Tools: read_file (optionally a line range), list_files, search_text, active_file, get_diagnostics.',
    'Prefer search_text before reading whole files, and read ranges rather than entire large files.',
    context?.proposeEdit
      ? 'To change code, call propose_edit with the exact existing text and its replacement. The user sees a diff and applies or discards it, so never claim a change was made — say what you proposed. Make one propose_edit call per logical change.'
      : 'This turn cannot edit files: describe the exact change instead.',
    context?.spawnSubagent
      ? 'You can delegate independent read-only work with spawn_subagent; it runs in the background and its result is reported back into this chat. Use list_subagents to check status.'
      : 'Subagents are not available in this turn; do the work directly.',
    'Use tools when facts about the code are needed. Do not invent file contents.',
    'Answer concisely with concrete file paths (write them as `path:line` so they become links) and code when useful.',
  ];
  if (extra.trim()) lines.push(extra.trim());
  return lines.join('\n');
}

interface ChatRequest {
  model: ResolvedHimModel;
  messages: ApiMessage[];
  tools: unknown[] | null;
  signal: AbortSignal;
  stream: boolean;
  onDelta?: (text: string) => void;
}

function parseError(text: string, status: number): Error {
  const error = new Error(`HTTP ${status}: ${text.trim().slice(0, 500)}`);
  (error as Error & { status?: number }).status = status;
  return error;
}

function messageFromJson(json: ApiResponse): ApiMessage {
  if (json.error) {
    throw new Error(
      typeof json.error === 'string' ? json.error : json.error.message || 'Provider error',
    );
  }
  const message = json.choices?.[0]?.message;
  if (!message) throw new Error('The provider returned no message.');
  return { role: 'assistant', content: message.content || '', tool_calls: message.tool_calls };
}

async function callChat(request: ChatRequest): Promise<ApiMessage> {
  const body: Record<string, unknown> = {
    model: request.model.model.id,
    messages: request.messages,
    temperature: 0.2,
    stream: request.stream,
  };
  if (request.tools?.length) {
    body.tools = request.tools;
    body.tool_choice = 'auto';
  }

  const response = await fetch(chatCompletionsUrl(request.model.provider.baseUrl), {
    method: 'POST',
    headers: requestHeaders(request.model.provider),
    body: JSON.stringify(body),
    signal: request.signal,
  });

  if (!response.ok) throw parseError(await response.text(), response.status);

  if (!request.stream || !response.body) {
    const text = await response.text();
    let json: ApiResponse;
    try {
      json = JSON.parse(text) as ApiResponse;
    } catch {
      throw new Error('The provider returned non-JSON output.');
    }
    return messageFromJson(json);
  }

  return readStream(response.body, request.onDelta);
}

/** Consumes an OpenAI-compatible SSE body into one assistant message. */
async function readStream(
  body: ReadableStream<Uint8Array>,
  onDelta?: (text: string) => void,
): Promise<ApiMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  let sawEvent = false;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice('data:'.length).trim();
        if (!payload || payload === '[DONE]') continue;
        sawEvent = true;
        let chunk: {
          choices?: Array<{
            delta?: {
              content?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
          error?: { message?: string } | string;
        };
        try {
          chunk = JSON.parse(payload);
        } catch {
          continue;
        }
        if (chunk.error) {
          throw new Error(
            typeof chunk.error === 'string'
              ? chunk.error
              : chunk.error.message || 'Provider error',
          );
        }
        const delta = chunk.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.content) {
          content += delta.content;
          onDelta?.(delta.content);
        }
        for (const call of delta.tool_calls || []) {
          const index = call.index ?? 0;
          const existing = calls.get(index) || { id: '', name: '', arguments: '' };
          if (call.id) existing.id = call.id;
          if (call.function?.name) existing.name += call.function.name;
          if (call.function?.arguments) existing.arguments += call.function.arguments;
          calls.set(index, existing);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!sawEvent) throw new Error('The provider did not stream any events.');

  const toolCalls: ApiToolCall[] = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, call]) => ({
      id: call.id || `call-${index}`,
      type: 'function' as const,
      function: { name: call.name, arguments: call.arguments || '{}' },
    }))
    .filter((call) => call.function.name);

  return {
    role: 'assistant',
    content,
    tool_calls: toolCalls.length ? toolCalls : undefined,
  };
}

export interface AgentRunInput {
  prompt: string;
  history: HimChatMessage[];
  modelRef?: HimModelRef | null;
  signal: AbortSignal;
  onEvent(event: AgentEvent): void;
  context?: AgentToolContext;
  /** Stream the answer token by token; falls back to one response on failure. */
  stream?: boolean;
  /** Extra system instructions from `him.chat.systemPrompt`. */
  systemPrompt?: string;
  configPath?: string;
  apiKey?: string;
  standalone?: HimStandaloneSettings;
  maxRounds?: number;
}

export async function runHimAgent(input: AgentRunInput): Promise<string> {
  const runtime = await resolveHimRuntime(
    input.configPath || '',
    input.apiKey || '',
    input.standalone,
  );
  if (!runtime) {
    throw new Error(
      'HIM+ has no provider configured. Open the HIM+ chat panel to connect one, or set him.provider.* settings.',
    );
  }
  if (runtime.keyError) throw new Error(runtime.keyError);

  const model = resolveHimModel(runtime.config, input.modelRef ?? null, 'primary');
  if (!model) {
    throw new Error('No enabled HIM+ model. Enable a provider/model in the HIM+ settings.');
  }

  const tools = toolDefinitions(input.context);
  const messages: ApiMessage[] = [
    { role: 'system', content: systemPrompt(model, input.context, input.systemPrompt || '') },
    ...input.history.slice(-24).map((message) => ({
      role: message.role,
      content: message.content,
    })),
    { role: 'user', content: input.prompt },
  ];

  const maxRounds = Math.min(Math.max(input.maxRounds ?? 16, 2), 40);
  let useTools = tools.length > 0;
  let stream = input.stream !== false;

  for (let round = 0; round < maxRounds; round += 1) {
    let reply: ApiMessage;
    try {
      reply = await callChat({
        model,
        messages,
        tools: useTools ? tools : null,
        signal: input.signal,
        stream,
        onDelta: (text) => input.onEvent({ type: 'delta', text }),
      });
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      if (stream && !input.signal.aborted) {
        // A provider that rejects streaming must not cost the user the answer.
        stream = false;
        reply = await callChat({
          model,
          messages,
          tools: useTools ? tools : null,
          signal: input.signal,
          stream: false,
        });
      } else if (useTools && status === 400) {
        useTools = false;
        messages.push({
          role: 'user',
          content:
            'The provider rejected tool definitions. Answer from the information in this conversation without tools.',
        });
        reply = await callChat({ model, messages, tools: null, signal: input.signal, stream: false });
      } else {
        throw error;
      }
    }

    messages.push(reply);
    if (!reply.tool_calls?.length) {
      const content = (reply.content || '').trim();
      if (!content) throw new Error('The model returned an empty response.');
      input.onEvent({ type: 'assistant', content });
      return content;
    }

    for (const call of reply.tool_calls) {
      if (input.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const name = call.function?.name || 'tool';
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function?.arguments || '{}') as Record<string, unknown>;
      } catch {
        args = {};
      }
      const detail =
        typeof args.path === 'string'
          ? args.path
          : typeof args.query === 'string'
            ? args.query
            : typeof args.task === 'string'
              ? String(args.task).slice(0, 60)
              : name;
      input.onEvent({ type: 'tool', name, detail, status: 'running' });
      let result: string;
      let status: 'done' | 'error' = 'done';
      try {
        result = await executeTool(name, args, input.context);
      } catch (error) {
        status = 'error';
        result = `Error: ${error instanceof Error ? error.message : String(error)}`;
      }
      input.onEvent({ type: 'tool', name, detail, status });
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: result.slice(0, 40_000),
      });
    }
  }
  throw new Error('The agent exceeded its tool-round limit.');
}
