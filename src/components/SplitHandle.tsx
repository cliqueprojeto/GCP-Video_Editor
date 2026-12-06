import React, { useState } from 'react';

interface SplitHandleProps {
  orientation: 'vertical' | 'horizontal';
  /** Legacy incremental mode: called at most once per animation frame with the batched delta. */
  onDelta?: (deltaPx: number) => void;
  /**
   * Fluid mode: called once per animation frame with the total distance dragged since the
   * pointer went down. Must only touch the DOM (CSS variables), never React state.
   */
  onLive?: (totalPx: number) => void;
  /** Fluid mode: called once when the drag ends (or per keyboard step) to persist the size. */
  onCommit?: (totalPx: number) => void;
  onReset?: () => void;
  title?: string;
  className?: string;
}

/**
 * Responsive drag-to-resize divider supporting mouse, trackpad, pen, and touch.
 * Double-click resets the panel back to its default size.
 */
export const SplitHandle: React.FC<SplitHandleProps> = ({
  orientation,
  onDelta,
  onLive,
  onCommit,
  onReset,
  title = 'Arraste para redimensionar · Duplo clique para restaurar padrão',
  className = '',
}) => {
  const [dragging, setDragging] = useState(false);
  const nudge = (px: number) => (onCommit ? onCommit(px) : onDelta?.(px));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    setDragging(true);
    const start = orientation === 'vertical' ? e.clientX : e.clientY;
    let current = start;
    let applied = start;
    let frame = 0;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';
    document.documentElement.classList.add('is-resizing');

    // One layout pass per displayed frame, however many pointer events the device sends.
    const flush = () => {
      frame = 0;
      if (current === applied) return;
      if (onLive) onLive(current - start);
      else onDelta?.(current - applied);
      applied = current;
    };
    const onMove = (ev: PointerEvent) => {
      current = orientation === 'vertical' ? ev.clientX : ev.clientY;
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const cleanup = () => {
      if (frame) cancelAnimationFrame(frame);
      flush();
      if (onLive || onCommit) onCommit?.(current - start);
      setDragging(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      document.documentElement.classList.remove('is-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      tabIndex={0}
      title={title}
      data-dragging={dragging ? 'true' : undefined}
      className={`split-handle split-${orientation} ${className}`.trim()}
      onPointerDown={handlePointerDown}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onReset?.();
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 16;
        if (orientation === 'vertical') {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            nudge(-step);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            nudge(step);
          }
        } else {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            nudge(-step);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            nudge(step);
          }
        }
        if (e.key === 'Home' && onReset) {
          e.preventDefault();
          onReset();
        }
      }}
    >
      <span className="split-handle-grip" aria-hidden="true" />
    </div>
  );
};
