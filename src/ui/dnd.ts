import { signal } from "@preact/signals";
import { addSegment, moveSegment, replaceWithClipFrame } from "../state/actions.ts";
import { layout, pxPerFrame } from "../state/store.ts";
import { scrollX } from "./timelineState.ts";

export type DragPayload =
  | { kind: "range"; clipId: string; start: number; end: number; label: string }
  | { kind: "frame"; clipId: string; frame: number; label: string }
  | { kind: "segment"; segmentId: string; label: string };

/** Insert at segment position `index` (drawn at output frame `frame`), or replace output frame `index`. */
export type DropTarget = { kind: "insert"; index: number; frame: number } | { kind: "frame"; index: number };

export const drag = signal<{ payload: DragPayload; x: number; y: number; target: DropTarget | null } | null>(null);

export function startDrag(payload: DragPayload, x: number, y: number): void {
  drag.value = { payload, x, y, target: dropTarget(payload, x, y) };
}

export function moveDrag(x: number, y: number): void {
  if (drag.value) drag.value = { ...drag.value, x, y, target: dropTarget(drag.value.payload, x, y) };
}

export function endDrag(): void {
  const current = drag.value;
  drag.value = null;
  const target = current?.target;
  if (!current || !target) return;
  const { payload } = current;
  if (payload.kind === "range" && target.kind === "insert") void addSegment(payload.clipId, payload.start, payload.end, target.index);
  if (payload.kind === "segment" && target.kind === "insert") moveSegment(payload.segmentId, target.index);
  if (payload.kind === "frame" && target.kind === "frame") void replaceWithClipFrame(target.index, payload.clipId, payload.frame);
}

/** Fractional output frame position under a viewport point, or null when the point isn't over the output lane. */
function outputFrameAt(x: number, y: number): number | null {
  const canvas = document.elementFromPoint(x, y)?.closest<HTMLCanvasElement>("canvas[data-lane=output]");
  if (!canvas) return null;
  return (x - canvas.getBoundingClientRect().left + scrollX.value) / pxPerFrame.value;
}

function dropTarget(payload: DragPayload, x: number, y: number): DropTarget | null {
  const position = outputFrameAt(x, y);
  if (position === null) return null;
  const { spans, frames } = layout.value;
  if (payload.kind === "frame") return frames.length ? { kind: "frame", index: Math.min(Math.floor(position), frames.length - 1) } : null;
  const index = spans.findIndex((span) => position < (span.start + span.end) / 2);
  if (index < 0) return { kind: "insert", index: spans.length, frame: frames.length };
  return { kind: "insert", index, frame: spans[index]!.start };
}
