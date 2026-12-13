import { cn } from '../lib/utils';

/** Vertical drag handle for resizable panels. Double-click resets the width. */
export function PanelResizeHandle({
  onStart,
  onReset,
  onNudge,
  value,
  min,
  max,
  className,
}: {
  onStart(event: React.PointerEvent): void;
  onReset(): void;
  onNudge(delta: number): void;
  value?: number;
  min?: number;
  max?: number;
  className?: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize · double-click to reset · arrow keys to adjust"
      onPointerDown={onStart}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          onNudge(-16);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          onNudge(16);
        }
      }}
      className={cn(
        // The visible line stays 4px; the pseudo-element widens the grab area.
        "group relative z-20 -mx-px w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-accent/25 active:bg-accent/40 before:absolute before:inset-y-0 before:left-[-6px] before:right-[-6px] before:content-['']",
        className,
      )}
    >
      <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-accent/30" />
    </div>
  );
}
