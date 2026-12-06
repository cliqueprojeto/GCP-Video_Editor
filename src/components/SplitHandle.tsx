import React, { useState } from 'react';

interface SplitHandleProps {
  orientation: 'vertical' | 'horizontal';
  onDelta: (deltaPx: number) => void;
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
  onReset,
  title = 'Arraste para redimensionar · Duplo clique para restaurar padrão',
  className = '',
}) => {
  const [dragging, setDragging] = useState(false);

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
    let last = orientation === 'vertical' ? e.clientX : e.clientY;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize';

    const onMove = (ev: PointerEvent) => {
      const curr = orientation === 'vertical' ? ev.clientX : ev.clientY;
      const delta = curr - last;
      if (delta !== 0) {
        last = curr;
        onDelta(delta);
      }
    };
    const cleanup = () => {
      setDragging(false);
      document.body.style.cursor = prevCursor;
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
            onDelta(-step);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            onDelta(step);
          }
        } else {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onDelta(-step);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onDelta(step);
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
