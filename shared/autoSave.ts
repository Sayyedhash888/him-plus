export const MIN_AUTO_SAVE_MS = 100;
export const MAX_AUTO_SAVE_MS = 300_000;
export const DEFAULT_AUTO_SAVE_MS = 1000;

/**
 * Normalizes an auto-save delay in milliseconds. Values <= 0 (or non-finite)
 * disable auto-save and return 0; positive values clamp to [100, 300000] ms.
 */
export function normalizeAutoSaveDelayMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.max(MIN_AUTO_SAVE_MS, Math.min(MAX_AUTO_SAVE_MS, Math.round(value)));
}
