import type { PermissionMode } from '../../types';
import { isMcpToolName } from '../mcpToolName.ts';
import { assessShellCommand } from './shellCommandPolicy.ts';

/**
 * Tool classification and approval policy for agent sessions.
 *
 * This is pure policy: it decides allow / ask / deny from the session
 * permission mode, the tool name and the tool arguments. It lives apart from
 * the tool executor so it can be reasoned about and tested without an Electron
 * runtime or a renderer bridge.
 */

export const READ_TOOL_NAMES = [
  'read_file',
  'list_directory',
  'search_files',
  'search_chats',
  'read_chat',
  'web_fetch',
  'git_status',
  'git_diff',
  'git_log',
  'get_diagnostics',
  'lsp_definition',
  'lsp_references',
  'lsp_symbols',
  'read_notebook',
  'spawn_subagent',
  'list_subagents',
  'read_background_process',
  'list_background_processes',
];

export const ALL_TOOL_NAMES = [
  ...READ_TOOL_NAMES,
  'write_file',
  'apply_patch',
  'delete_path',
  'move_path',
  'git_commit',
  'run_notebook_cell',
  'run_terminal_command',
  'start_background_process',
  'stop_background_process',
];

export function isDestructiveCommand(command: string): boolean {
  return assessShellCommand(command).requiresApproval;
}

export type ApprovalPolicy = 'allow' | 'ask' | 'deny';

export function approvalPolicy(
  permission: PermissionMode,
  toolName: string,
  args: Record<string, unknown>,
): ApprovalPolicy {
  if (isMcpToolName(toolName)) {
    if (permission === 'plan') return 'deny';
    if (permission === 'auto') return 'allow';
    return 'ask';
  }
  if (permission === 'plan') {
    return READ_TOOL_NAMES.includes(toolName) ? 'allow' : 'deny';
  }
  if (!ALL_TOOL_NAMES.includes(toolName)) return 'deny';
  if (permission === 'auto') {
    // A background process is a real shell, so it gets the same destructive
    // gate as a foreground command.
    if (toolName === 'run_terminal_command' || toolName === 'start_background_process') {
      const command = typeof args.command === 'string' ? args.command : '';
      return isDestructiveCommand(command) ? 'ask' : 'allow';
    }
    return 'allow';
  }
  return READ_TOOL_NAMES.includes(toolName) ? 'allow' : 'ask';
}
