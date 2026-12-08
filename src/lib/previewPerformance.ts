type Phase = 'timeline-edit' | 'media-sync' | 'composition' | 'waiting-for-media' | 'seek-to-canvas';

const enabled = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('gcp-perf');
const capacity = 1024;
const samples: { phase: Phase; elapsedMs: number; detail?: number }[] = [];
let next = 0;

export function performanceStart(): number | undefined {
  return enabled ? performance.now() : undefined;
}

export function recordPreviewPerformance(phase: Phase, start: number | undefined, detail?: number) {
  if (start === undefined) return;
  samples[next] = { phase, elapsedMs: performance.now() - start, detail };
  next = (next + 1) % capacity;
}

if (enabled) {
  Object.assign(window, {
    gcpPreviewPerformance: {
      download() {
        const ordered = [...samples.slice(next), ...samples.slice(0, next)];
        const url = URL.createObjectURL(new Blob([JSON.stringify(ordered, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'gcp-preview-performance.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      reset() {
        samples.length = 0;
        next = 0;
      },
    },
  });
}
