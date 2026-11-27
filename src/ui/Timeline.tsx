import { useSignalEffect } from "@preact/signals";
import type { TargetedMouseEvent, TargetedPointerEvent } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { isKeyframe } from "../engine/layout.ts";
import { markedRange, removeClip, trimSegment } from "../state/actions.ts";
import { clipById, clips, draftOutput, headOf, imports, layout, output, playhead, setHead, settings, view } from "../state/store.ts";
import type { ClipImport, Segment, SourceClip, View } from "../state/types.ts";
import { drag, endDrag, moveDrag, startDrag } from "./dnd.ts";
import { COLORS, drawDeletion, drawFrames, drawPlayhead, drawRange, frameX, type Viewport } from "./lane.ts";
import { selectLane } from "./playback.ts";
import { menu } from "./menuState.ts";
import { contentWidth, LABEL_WIDTH, pxPerFrame, scrollX, setZoom, trackWidth } from "./timelineState.ts";

const SOURCE_HEIGHT = 58;
const OUTPUT_HEIGHT = 78;
const RULER_HEIGHT = 22;
const HEADER_HEIGHT = 16;
/** Vertical pointer travel that turns a scrub on a source lane into a drag. */
const DRAG_THRESHOLD = 18;
const EDGE_GRAB = 6;
/** Pointer distance within which a dragged in-point snaps to a keyframe. */
const KEYFRAME_SNAP = 12;

/** Wheel delta in pixels; Firefox reports mouse wheels in lines. */
const wheelPixels = (e: WheelEvent): number => (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY);

export function Timeline() {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scroller.current!;
    const observer = new ResizeObserver(() => (trackWidth.value = Math.max(100, element.clientWidth - LABEL_WIDTH)));
    observer.observe(element);
    const onWheel = (e: WheelEvent) => {
      if (!e.altKey && !e.ctrlKey && !e.metaKey) return;
      // Also stops Firefox's Alt+wheel history navigation and the browser's Ctrl+wheel page zoom.
      e.preventDefault();
      setZoom(pxPerFrame.value * Math.exp(-wheelPixels(e) * 0.002), e.clientX - element.getBoundingClientRect().left - LABEL_WIDTH);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Keep the DOM scroll position in step with zoom changes made in code.
  useSignalEffect(() => {
    const element = scroller.current;
    if (element && Math.abs(element.scrollLeft - scrollX.value) > 1) element.scrollLeft = scrollX.value;
  });

  return (
    <div class="timeline" ref={scroller} onScroll={(e) => (scrollX.value = e.currentTarget.scrollLeft)}>
      <div class="timeline-inner" style={{ width: `${LABEL_WIDTH + contentWidth.value}px` }}>
        <Ruler />
        {clips.value.map((clip) => (
          <SourceLane key={clip.id} clipId={clip.id} />
        ))}
        {imports.value.map((item) => (
          <ImportLane key={item.id} item={item} />
        ))}
        {clips.value.length === 0 && imports.value.length === 0 && <div class="lane-empty">Drop video files here or use Import. Each one becomes a source lane.</div>}
        <OutputLane />
      </div>
    </div>
  );
}

interface LaneCanvasProps {
  height: number;
  lane?: string;
  draw: (v: Viewport) => void;
  onPointerDown?: (e: TargetedPointerEvent<HTMLCanvasElement>) => void;
  onPointerMove?: (e: TargetedPointerEvent<HTMLCanvasElement>) => void;
  onContextMenu?: (e: TargetedMouseEvent<HTMLCanvasElement>) => void;
}

/** A viewport-wide canvas that stays in place while the lane scrolls, redrawn when any signal it reads changes. */
function LaneCanvas({ height, lane, draw, onPointerDown, onPointerMove, onContextMenu }: LaneCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useSignalEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const width = trackWidth.value;
    const dpr = devicePixelRatio;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    draw({ ctx, width, height, scroll: scrollX.value, pxPerFrame: pxPerFrame.value });
  });
  return <canvas ref={ref} class="lane-canvas" data-lane={lane} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onContextMenu={onContextMenu} />;
}

const frameAtPointer = (e: { offsetX: number }): number => (e.offsetX + scrollX.value) / pxPerFrame.value;

/** Frame under a pointer event that may have been dispatched to another element (pointer capture, window). */
const frameAtClientX = (canvas: HTMLCanvasElement, clientX: number): number => Math.floor((clientX - canvas.getBoundingClientRect().left + scrollX.value) / pxPerFrame.value);

/** Routes pointer moves and release to callbacks while the button is held, even outside the element. */
function trackPointer(e: TargetedPointerEvent<HTMLElement>, onMove: (e: PointerEvent) => void, onUp: (e: PointerEvent) => void): void {
  const element = e.currentTarget;
  element.setPointerCapture(e.pointerId);
  const move = (event: PointerEvent) => onMove(event);
  const up = (event: PointerEvent) => {
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
    onUp(event);
  };
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
}

function Ruler() {
  const draw = (v: Viewport) => {
    const fps = settings.value?.fps ?? 30;
    const { ctx } = v;
    // Smallest label interval (in frames) that keeps labels at least 70 px apart.
    const intervals = [1, 2, 5, 10, fps / 2, fps, 2 * fps, 5 * fps, 10 * fps, 30 * fps, 60 * fps, 300 * fps];
    const interval = intervals.find((n) => n * v.pxPerFrame >= 70) ?? intervals.at(-1)!;
    const first = Math.floor(v.scroll / v.pxPerFrame / interval) * interval;
    ctx.fillStyle = "#8b8f98";
    ctx.font = "10px ui-monospace, monospace";
    ctx.textBaseline = "top";
    for (let frame = first; frameX(v, frame) < v.width; frame += interval) {
      const x = Math.round(frameX(v, frame));
      ctx.fillRect(x, 12, 1, 10);
      ctx.fillText(interval < fps ? `${frame}` : `${Math.round(frame / fps)}s`, x + 3, 2);
    }
    drawPlayhead(v, playhead.value);
  };
  const seek = (e: TargetedPointerEvent<HTMLCanvasElement>) => {
    setHead(view.value, frameAtPointer(e));
    trackPointer(
      e,
      (move) => setHead(view.value, frameAtPointer(move)),
      () => undefined,
    );
  };
  return (
    <div class="lane ruler">
      <div class="lane-label">{view.value.lane === "output" ? "Output" : clipById(view.value.clipId)?.name}</div>
      <LaneCanvas height={RULER_HEIGHT} draw={draw} onPointerDown={seek} />
    </div>
  );
}

function SourceLane({ clipId }: { clipId: string }) {
  const lane: View = { lane: "clip", clipId };
  const clip = clipById(clipId);
  if (!clip) return null;
  const active = view.value.lane === "clip" && view.value.clipId === clipId;

  const draw = (v: Viewport) => {
    const current = clipById(clipId);
    if (!current) return;
    drawFrames(v, current.frames.length, (i) => ({ kind: current.frames[i]!.kind, thumb: current.thumbs[Math.floor(i / current.thumbEvery)] }));
    const { in: markIn, out: markOut } = current.marks;
    if (markIn !== null || markOut !== null) {
      const [start, end] = markedRange(current);
      drawRange(v, start, end, COLORS.marks);
      v.ctx.fillStyle = COLORS.keyframeEdit;
      if (markIn !== null) v.ctx.fillRect(frameX(v, markIn), 0, 2, v.height);
      if (markOut !== null) v.ctx.fillRect(frameX(v, markOut) - 2, 0, 2, v.height);
    }
    drawPlayhead(v, headOf(lane));
  };

  const onPointerDown = (e: TargetedPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    selectLane(lane);
    const canvas = e.currentTarget;
    const grabbed = Math.floor(frameAtPointer(e));
    setHead(lane, grabbed);
    const startY = e.clientY;
    let dragging = false;
    trackPointer(
      e,
      (move) => {
        if (!dragging && Math.abs(move.clientY - startY) > DRAG_THRESHOLD) {
          dragging = true;
          const current = clipById(clipId)!;
          const [start, end] = markedRange(current);
          const inRange = (current.marks.in !== null || current.marks.out !== null) && grabbed >= start && grabbed < end;
          startDrag(
            inRange
              ? { kind: "range", clipId, start, end, label: `${current.name} [${start}–${end})` }
              : { kind: "frame", clipId, frame: grabbed, label: `${current.name} #${grabbed} → keyframe` },
            move.clientX,
            move.clientY,
          );
        }
        if (dragging) moveDrag(move.clientX, move.clientY);
        else setHead(lane, frameAtClientX(canvas, move.clientX));
      },
      () => dragging && endDrag(),
    );
  };

  const keyframes = clip.frames.filter((f) => f.kind === "idr").length;
  const unused = !output.value.some((s) => s.clipId === clipId);
  return (
    <div class={`lane source${active ? " active" : ""}`}>
      <div class="lane-label" style={{ "--hue": clip.hue }} onClick={() => selectLane(lane)}>
        <span class="lane-name" title={clip.name}>
          {clip.name}
        </span>
        <span class="lane-meta">
          {clip.frames.length} fr · {keyframes} I
        </span>
        {unused && (
          <button class="icon" title="Remove clip" onClick={() => removeClip(clipId)}>
            ×
          </button>
        )}
      </div>
      <LaneCanvas height={SOURCE_HEIGHT} draw={draw} onPointerDown={onPointerDown} />
    </div>
  );
}

function ImportLane({ item }: { item: ClipImport }) {
  return (
    <div class="lane source importing">
      <div class="lane-label">
        <span class="lane-name">{item.name}</span>
        <span class="lane-meta">normalizing {Math.round(item.progress * 100)}%</span>
      </div>
      <div class="import-progress" style={{ width: `${trackWidth.value}px` }}>
        <div style={{ width: `${item.progress * 100}%` }} />
      </div>
    </div>
  );
}

type Edge = { segmentId: string; side: "in" | "out" };

/** The segment edge within grabbing distance of output frame position `position`, if any. */
function edgeAt(position: number): Edge | null {
  const grab = EDGE_GRAB / pxPerFrame.value;
  for (const span of layout.value.spans) {
    if (Math.abs(position - span.start) <= grab && position >= span.start) return { segmentId: span.segment.id, side: "in" };
    if (Math.abs(position - span.end) <= grab && position <= span.end) return { segmentId: span.segment.id, side: "out" };
  }
  return null;
}

/** Whether the segment's source frame `source` is a keyframe: one of the clip's own, or one inserted by an edit. */
const startsWithKeyframe = (clip: SourceClip, segment: Segment, source: number): boolean =>
  isKeyframe(clip.frames[source]!.kind) || segment.edits[source]?.kind === "keyframe";

/**
 * The nearest keyframe to in-point `source` within snapping distance, else `source` itself. Starting
 * anywhere else encodes a new keyframe, so a cut near an existing one most likely means that one.
 */
function snapIn(clip: SourceClip, segment: Segment, source: number): number {
  const reach = Math.floor(KEYFRAME_SNAP / pxPerFrame.value);
  for (let distance = 0; distance <= reach; distance++) {
    for (const candidate of [source - distance, source + distance]) {
      if (candidate >= 0 && candidate < segment.out && startsWithKeyframe(clip, segment, candidate)) return candidate;
    }
  }
  return source;
}

function OutputLane() {
  const lane: View = { lane: "output" };
  const active = view.value.lane === "output";
  const fps = settings.value?.fps ?? 30;
  const { frames, error } = layout.value;

  const draw = (v: Viewport) => {
    const { frames, spans, deletions, error } = layout.value;
    const { ctx } = v;
    for (const span of spans) {
      const clip = clipById(span.segment.clipId);
      const x = frameX(v, span.start);
      const width = (span.end - span.start) * v.pxPerFrame;
      ctx.fillStyle = `hsl(${clip?.hue ?? 0} 45% 30%)`;
      ctx.fillRect(x, 0, width, HEADER_HEIGHT - 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, 0, width, HEADER_HEIGHT);
      ctx.clip();
      ctx.fillStyle = "#e8e8ec";
      ctx.font = "10px system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(`${clip?.name ?? "?"}  [${span.segment.in}–${span.segment.out})`, Math.max(x, 0) + 4, HEADER_HEIGHT / 2);
      ctx.restore();
    }
    const segments = new Map(spans.map((span) => [span.segment.id, span.segment]));
    drawFrames(
      v,
      frames.length,
      (i) => {
        const f = frames[i]!;
        const clip = clipById(f.clipId)!;
        const edit = segments.get(f.segmentId)?.edits[f.source];
        return {
          kind: f.frame.kind,
          color: f.edit === "keyframe" ? COLORS.keyframeEdit : f.edit === "duplicate" ? COLORS.duplicate : undefined,
          thumb: edit?.kind === "keyframe" ? edit.thumb : clip.thumbs[Math.floor(f.source / clip.thumbEvery)],
        };
      },
      HEADER_HEIGHT,
    );
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    for (const span of spans) ctx.fillRect(Math.round(frameX(v, span.end)) - 1, 0, 1, v.height);
    for (const deletion of deletions) drawDeletion(v, deletion.at);

    const target = drag.value?.target;
    if (target?.kind === "insert") {
      ctx.fillStyle = COLORS.drop;
      ctx.fillRect(frameX(v, target.frame) - 1, 0, 3, v.height);
    }
    if (target?.kind === "frame") {
      ctx.strokeStyle = COLORS.drop;
      ctx.lineWidth = 2;
      ctx.strokeRect(frameX(v, target.index) + 1, 1, Math.max(3, v.pxPerFrame - 2), v.height - 2);
    }
    if (frames.length) drawPlayhead(v, headOf(lane));
    if (error) {
      ctx.fillStyle = COLORS.delete;
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillText(error, 8, v.height / 2);
    }
  };

  const onPointerDown = (e: TargetedPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const position = frameAtPointer(e);
    const edge = edgeAt(position);
    if (edge) return startTrim(e, edge);
    selectLane(lane);
    setHead(lane, Math.floor(position));
    const canvas = e.currentTarget;
    const span = layout.value.spans.find((s) => position >= s.start && position < s.end);
    const startX = e.clientX;
    const reorder = span && e.offsetY < HEADER_HEIGHT;
    let dragging = false;
    trackPointer(
      e,
      (move) => {
        if (reorder && !dragging && Math.abs(move.clientX - startX) > 6) {
          dragging = true;
          startDrag({ kind: "segment", segmentId: span.segment.id, label: clipById(span.segment.clipId)?.name ?? "segment" }, move.clientX, move.clientY);
        }
        if (dragging) moveDrag(move.clientX, move.clientY);
        else setHead(lane, frameAtClientX(canvas, move.clientX));
      },
      () => dragging && endDrag(),
    );
  };

  const startTrim = (e: TargetedPointerEvent<HTMLCanvasElement>, edge: Edge) => {
    const segment = output.value.find((s) => s.id === edge.segmentId)!;
    const clip = clipById(segment.clipId)!;
    const startX = e.clientX;
    const trimmed = (clientX: number) => {
      const delta = Math.round((clientX - startX) / pxPerFrame.value);
      return edge.side === "in"
        ? { ...segment, in: snapIn(clip, segment, Math.min(segment.out - 1, Math.max(0, segment.in + delta))) }
        : { ...segment, out: Math.max(segment.in + 1, Math.min(clip.frames.length, segment.out + delta)) };
    };
    trackPointer(
      e,
      (move) => {
        const next = trimmed(move.clientX);
        draftOutput.value = output.value.map((s) => (s.id === segment.id ? next : s));
      },
      (up) => {
        draftOutput.value = null;
        const next = trimmed(up.clientX);
        void trimSegment(segment.id, next.in, next.out);
      },
    );
  };

  const onMove = (e: TargetedPointerEvent<HTMLCanvasElement>) => {
    if (e.buttons === 0) e.currentTarget.style.cursor = edgeAt(frameAtPointer(e)) ? "ew-resize" : e.offsetY < HEADER_HEIGHT ? "grab" : "";
  };

  return (
    <div class={`lane output${active ? " active" : ""}`}>
      <div class="lane-label" onClick={() => selectLane(lane)}>
        <span class="lane-name">Output</span>
        <span class="lane-meta">
          {frames.length} fr · {(frames.length / fps).toFixed(2)}s
        </span>
        {error && <span class="lane-error">{error}</span>}
      </div>
      <LaneCanvas height={OUTPUT_HEIGHT} lane="output" draw={draw} onPointerDown={onPointerDown} onPointerMove={onMove} onContextMenu={openFrameMenu} />
    </div>
  );
}

function openFrameMenu(e: TargetedMouseEvent<HTMLCanvasElement>): void {
  e.preventDefault();
  const index = Math.floor(frameAtPointer(e));
  if (index >= layout.value.frames.length) return;
  selectLane({ lane: "output" });
  setHead({ lane: "output" }, index);
  menu.value = { x: e.clientX, y: e.clientY, index };
}
