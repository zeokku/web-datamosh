import type { FrameKind } from "../h264/frame.ts";

/** Frame type and edit colors, shared with the CSS legend. */
export const COLORS = {
  idr: "#ff4d6d",
  i: "#ff922b",
  p: "#3d5a80",
  b: "#7950f2",
  keyframeEdit: "#ffd43b",
  duplicate: "#20c997",
  delete: "#ff4d6d",
  playhead: "#ffffff",
  marks: "rgba(255, 212, 59, 0.16)",
  drop: "#ffd43b",
} as const;

export const STRIP_HEIGHT = 10;

export interface Viewport {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** Horizontal scroll in CSS pixels. */
  scroll: number;
  pxPerFrame: number;
}

export interface LaneFrame {
  kind: FrameKind;
  color?: string;
  thumb?: ImageBitmap;
}

/** Visible frame range `[first, last)`. */
export function visibleFrames(v: Viewport, count: number): [number, number] {
  return [Math.max(0, Math.floor(v.scroll / v.pxPerFrame)), Math.min(count, Math.ceil((v.scroll + v.width) / v.pxPerFrame) + 1)];
}

export const frameX = (v: Viewport, frame: number): number => frame * v.pxPerFrame - v.scroll;

/** Draws thumbnails across the lane and a frame-type strip along its bottom. */
export function drawFrames(v: Viewport, count: number, frameAt: (i: number) => LaneFrame, top = 0): void {
  const { ctx, pxPerFrame } = v;
  const stripTop = v.height - STRIP_HEIGHT;
  const [first, last] = visibleFrames(v, count);

  // Thumbnails: one per slot of thumbnail width, or one per frame once frames are wider than that.
  const sample = first < last ? frameAt(first).thumb : undefined;
  const thumbHeight = stripTop - top;
  const thumbWidth = sample ? (sample.width * thumbHeight) / sample.height : thumbHeight * (16 / 9);
  const step = Math.max(1, Math.ceil(thumbWidth / pxPerFrame));
  ctx.save();
  ctx.beginPath();
  ctx.rect(frameX(v, 0), top, count * pxPerFrame, thumbHeight);
  ctx.clip();
  for (let i = first - (first % step); i < last; i += step) {
    const thumb = frameAt(i).thumb;
    if (thumb) ctx.drawImage(thumb, frameX(v, i), top, thumbWidth, thumbHeight);
  }
  ctx.restore();

  // Strip: below 1 px per frame, keyframes win over P-frames so none disappear when zoomed out.
  for (let i = first; i < last; i++) {
    const frame = frameAt(i);
    const x = frameX(v, i);
    const width = Math.max(1, pxPerFrame - (pxPerFrame >= 4 ? 1 : 0));
    const important = frame.kind !== "p" || frame.color;
    if (!important && pxPerFrame < 1 && i % Math.ceil(1 / pxPerFrame) !== 0) continue;
    ctx.fillStyle = frame.color ?? COLORS[frame.kind];
    ctx.fillRect(Math.floor(x), stripTop, important ? Math.max(2, width) : width, STRIP_HEIGHT);
  }
  if (pxPerFrame >= 14) drawFrameLetters(v, first, last, frameAt, stripTop);
}

function drawFrameLetters(v: Viewport, first: number, last: number, frameAt: (i: number) => LaneFrame, stripTop: number): void {
  const { ctx } = v;
  ctx.font = "9px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  for (let i = first; i < last; i++) {
    const kind = frameAt(i).kind;
    ctx.fillText(kind === "idr" ? "I" : kind.toUpperCase(), frameX(v, i) + v.pxPerFrame / 2, stripTop + STRIP_HEIGHT / 2 + 0.5);
  }
}

export function drawPlayhead(v: Viewport, frame: number): void {
  const x = Math.floor(frameX(v, frame));
  v.ctx.fillStyle = "rgba(255,255,255,0.18)";
  v.ctx.fillRect(x, 0, Math.max(1, v.pxPerFrame), v.height);
  v.ctx.fillStyle = COLORS.playhead;
  v.ctx.fillRect(x, 0, 1, v.height);
}

export function drawRange(v: Viewport, start: number, end: number, color: string): void {
  v.ctx.fillStyle = color;
  v.ctx.fillRect(frameX(v, start), 0, (end - start) * v.pxPerFrame, v.height);
}

/** A small downward triangle at a frame boundary, marking a deleted frame. */
export function drawDeletion(v: Viewport, at: number): void {
  const x = frameX(v, at);
  const { ctx } = v;
  ctx.fillStyle = COLORS.delete;
  ctx.beginPath();
  ctx.moveTo(x - 4, v.height - STRIP_HEIGHT - 7);
  ctx.lineTo(x + 4, v.height - STRIP_HEIGHT - 7);
  ctx.lineTo(x, v.height - STRIP_HEIGHT - 1);
  ctx.fill();
  ctx.fillRect(x - 0.5, v.height - STRIP_HEIGHT, 1, STRIP_HEIGHT);
}
