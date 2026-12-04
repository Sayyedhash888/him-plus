/**
 * MCP tool names are namespaced as `mcp__<server>__<tool>`.
 *
 * Kept in its own module so pure policy code can recognise them without
 * importing the MCP client, which reaches for the renderer bridge.
 */
export function isMcpToolName(name: string): boolean {
  return typeof name === 'string' && name.startsWith('mcp__');
}
