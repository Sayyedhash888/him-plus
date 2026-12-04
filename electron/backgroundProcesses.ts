/**
 * Bookkeeping for background processes started by agent tools.
 *
 * Entries outlive the tool call that started them, so the registry bounds how
 * many it keeps and can terminate everything it started when the app quits.
 * It holds no Electron or process state of its own: the caller supplies the
 * handle and decides how to kill it.
 */

export interface BackgroundEntry<THandle = unknown> {
  id: string;
  command: string;
  cwd: string;
  handle: THandle;
  running: boolean;
  code: number | null;
  startedAt: number;
  endedAt?: number;
  output: string;
  truncated: boolean;
}

export interface BackgroundRegistryOptions {
  maxEntries?: number;
  maxOutput?: number;
}

const DEFAULT_MAX_ENTRIES = 20;
const DEFAULT_MAX_OUTPUT = 200_000;

export class BackgroundRegistry<THandle = unknown> {
  private readonly entries = new Map<string, BackgroundEntry<THandle>>();
  private readonly maxEntries: number;
  private readonly maxOutput: number;

  constructor(options: BackgroundRegistryOptions = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.maxOutput = options.maxOutput ?? DEFAULT_MAX_OUTPUT;
  }

  add(entry: BackgroundEntry<THandle>): void {
    if (this.entries.has(entry.id)) {
      this.entries.set(entry.id, entry);
      return;
    }
    if (this.entries.size >= this.maxEntries) {
      const finished = [...this.entries.values()].find((item) => !item.running);
      // Refusing beats silently killing a process the user is still using.
      if (!finished) {
        throw new Error('Too many background processes are running. Stop one first.');
      }
      this.entries.delete(finished.id);
    }
    this.entries.set(entry.id, entry);
  }

  get(id: string): BackgroundEntry<THandle> | undefined {
    return this.entries.get(id);
  }

  list(): BackgroundEntry<THandle>[] {
    return [...this.entries.values()];
  }

  delete(id: string): boolean {
    return this.entries.delete(id);
  }

  append(id: string, chunk: string): void {
    const entry = this.entries.get(id);
    if (!entry || !chunk) return;
    entry.output += chunk;
    if (entry.output.length > this.maxOutput) {
      entry.output = entry.output.slice(entry.output.length - this.maxOutput);
      entry.truncated = true;
    }
  }

  markExited(id: string, code: number | null): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.running = false;
    entry.code = code;
    entry.endedAt = Date.now();
  }

  /** Terminate every running entry and return how many were killed. */
  killAll(kill: (handle: THandle) => void): number {
    let killed = 0;
    for (const entry of this.entries.values()) {
      if (!entry.running) continue;
      kill(entry.handle);
      entry.running = false;
      entry.endedAt = Date.now();
      killed += 1;
    }
    return killed;
  }
}
