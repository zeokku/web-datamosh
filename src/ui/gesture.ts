import type { Placement } from "../state/types.ts";

export interface Point {
  x: number;
  y: number;
}

/** `hx`/`hy` pick the dragged handle: -1 left/top, 1 right/bottom, 0 an edge's middle. */
export type Gesture = { kind: "move" } | { kind: "resize"; hx: -1 | 0 | 1; hy: -1 | 0 | 1 } | { kind: "rotate" };

export interface GestureStart {
  placement: Placement;
  /** Picture size in project pixels at scale 1 (the fit/fill size). */
  unit: { width: number; height: number };
  pointer: Point;
}

const MIN_SIZE = 2;
const ROTATION_SNAP = 15;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Degrees in [-180, 180). */
export const wrapDegrees = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

const rotate = ({ x, y }: Point, degrees: number): Point => {
  const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
};

/** The placement after dragging from `start.pointer` to `pointer` (both in project pixels). */
export function applyGesture(gesture: Gesture, start: GestureStart, pointer: Point, snap: boolean): Placement {
  const p = start.placement;
  if (gesture.kind === "move") return { ...p, x: p.x + pointer.x - start.pointer.x, y: p.y + pointer.y - start.pointer.y };
  if (gesture.kind === "rotate") {
    const angle = (q: Point) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
    const rotation = p.rotation + angle(pointer) - angle(start.pointer);
    return { ...p, rotation: wrapDegrees(snap ? Math.round(rotation / ROTATION_SNAP) * ROTATION_SNAP : rotation) };
  }
  return resize(gesture.hx, gesture.hy, start, pointer);
}

/** Scales from a handle with the opposite handle fixed; corners keep the X/Y ratio, edges stretch one axis. */
function resize(hx: -1 | 0 | 1, hy: -1 | 0 | 1, start: GestureStart, pointer: Point): Placement {
  const p = start.placement;
  const [w0, h0] = [start.unit.width * p.scaleX, start.unit.height * p.scaleY];
  // The pointer's travel along the picture's own (rotated) axes.
  const delta = rotate({ x: pointer.x - start.pointer.x, y: pointer.y - start.pointer.y }, -p.rotation);
  let [w, h] = [w0, h0];
  if (hx && hy) {
    const factor = Math.max(MIN_SIZE / Math.min(w0, h0), 1 + (hx * delta.x * w0 + hy * delta.y * h0) / (w0 * w0 + h0 * h0));
    [w, h] = [w0 * factor, h0 * factor];
  } else if (hx) w = Math.max(MIN_SIZE, w0 + hx * delta.x);
  else h = Math.max(MIN_SIZE, h0 + hy * delta.y);
  const anchor = rotate({ x: (-hx * w0) / 2, y: (-hy * h0) / 2 }, p.rotation);
  const offset = rotate({ x: (hx * w) / 2, y: (hy * h) / 2 }, p.rotation);
  return { ...p, x: p.x + anchor.x + offset.x, y: p.y + anchor.y + offset.y, scaleX: w / start.unit.width, scaleY: h / start.unit.height };
}

/** Uniform scale about the center, e.g. from the wheel. */
export const scaleBy = (p: Placement, factor: number): Placement => ({ ...p, scaleX: p.scaleX * factor, scaleY: p.scaleY * factor });
