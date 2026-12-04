import type { AgentStatus, PermissionMode } from '../../types';

/**
 * Subagent permission resolution and bookkeeping.
 *
 * Pure logic kept apart from the tool executor so the rules can be tested
 * without a renderer bridge.
 */

export function resolveSubagentPermission(
  parent: PermissionMode,
  requested?: string,
): PermissionMode {
  const valid: PermissionMode =
    requested === 'plan' || requested === 'review' || requested === 'auto' ? requested : 'plan';
  // Approval cards render for the active session only, and spawning a subagent
  // deliberately keeps the parent active. A child in review mode would wait for
  // a card nobody can reach and the parent would block on it forever, so the
  // only mode a child may inherit is one that never asks.
  return parent === 'auto' && valid === 'auto' ? 'auto' : 'plan';
}

export function subagentRunFailed(status: AgentStatus): boolean {
  return status !== 'completed';
}

export class SubagentRegistry {
  private readonly children = new Map<string, string[]>();
  private readonly parents = new Map<string, string>();

  register(parentId: string, childId: string): void {
    const existing = this.children.get(parentId) ?? [];
    existing.push(childId);
    this.children.set(parentId, existing);
    this.parents.set(childId, parentId);
  }

  childrenOf(parentId: string): string[] {
    return [...(this.children.get(parentId) ?? [])];
  }

  isSubagent(sessionId: string): boolean {
    return this.parents.has(sessionId);
  }

  /** Subagents are one level deep: a child cannot delegate further. */
  canSpawn(sessionId: string): boolean {
    return !this.parents.has(sessionId);
  }

  forget(sessionId: string): void {
    const kids = this.children.get(sessionId);
    if (kids) {
      for (const kid of kids) this.parents.delete(kid);
      this.children.delete(sessionId);
    }
    const parentId = this.parents.get(sessionId);
    if (parentId) {
      const siblings = (this.children.get(parentId) ?? []).filter((id) => id !== sessionId);
      if (siblings.length > 0) this.children.set(parentId, siblings);
      else this.children.delete(parentId);
      this.parents.delete(sessionId);
    }
  }

  /** Drop links to sessions that no longer exist, so the maps cannot grow. */
  prune(exists: (sessionId: string) => boolean): void {
    for (const [parentId, kids] of [...this.children]) {
      const kept = kids.filter((id) => exists(id));
      for (const kid of kids) {
        if (!exists(kid)) this.parents.delete(kid);
      }
      if (kept.length > 0) this.children.set(parentId, kept);
      else this.children.delete(parentId);
    }
  }
}
