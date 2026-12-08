import type { TimelineClip } from '../types/editor';

/** Queries temporal overlap while preserving the project's ordering for equal blend priorities. */
export function indexClipIntervals(clips: TimelineClip[]) {
  const entries = clips.map((clip, order) => ({ clip, order, end: clip.start + clip.duration }));
  entries.sort((a, b) => a.clip.start - b.clip.start);
  const maxEnds = new Float64Array(entries.length * 4);
  function build(node: number, start: number, end: number): number {
    if (end - start === 1) return maxEnds[node] = entries[start].end;
    const mid = (start + end) >>> 1;
    return maxEnds[node] = Math.max(build(node * 2, start, mid), build(node * 2 + 1, mid, end));
  }
  if (entries.length) build(1, 0, entries.length);
  return (from: number, to = from, includeEnd = false): TimelineClip[] => {
    const matches: typeof entries = [];
    function collect(node: number, start: number, end: number) {
      if (entries[start].clip.start > to || maxEnds[node] < from ||
          (!includeEnd && maxEnds[node] === from)) return;
      if (end - start === 1) {
        matches.push(entries[start]);
        return;
      }
      const mid = (start + end) >>> 1;
      collect(node * 2, start, mid);
      collect(node * 2 + 1, mid, end);
    }
    if (entries.length) collect(1, 0, entries.length);
    matches.sort((a, b) => a.order - b.order);
    return matches.map(({ clip }) => clip);
  };
}
