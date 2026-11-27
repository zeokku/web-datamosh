import type { Placement } from "../state/types.ts";

export interface Point {
  x: number;
  y: number;
}

/** `hx`/`hy` pick the dragged handle: -1 left/top, 1 right/bottom, 0 an edge's middle. */
export type Gesture = { kind: "move" } | { kind: "resize"; hx: -1 | 0 | 1; hy: -1 | 0 | 1 } | { kind: "rotate" };

export interface Size {
  width: number;
  height: number;
}

export interface GestureStart {
  placement: Placement;
  /** Picture size in project pixels at scale 1 (the fit/fill size). */
  unit: Size;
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
  return resized(p, start.unit, hx, hy, w, h);
}

/** `p` resized to `w`×`h` project pixels, with the handle opposite to `hx`/`hy` kept in place. */
function resized(p: Placement, unit: Size, hx: number, hy: number, w: number, h: number): Placement {
  const anchor = rotate({ x: (-hx * unit.width * p.scaleX) / 2, y: (-hy * unit.height * p.scaleY) / 2 }, p.rotation);
  const offset = rotate({ x: (hx * w) / 2, y: (hy * h) / 2 }, p.rotation);
  return { ...p, x: p.x + anchor.x + offset.x, y: p.y + anchor.y + offset.y, scaleX: w / unit.width, scaleY: h / unit.height };
}

/** Uniform scale about the center, e.g. from the wheel. */
export const scaleBy = (p: Placement, factor: number): Placement => ({ ...p, scaleX: p.scaleX * factor, scaleY: p.scaleY * factor });

/** Snap lines being hit: a vertical line at `x` and a horizontal one at `y`, in project pixels. */
export interface Guides {
  x: number | null;
  y: number | null;
}

export const NO_GUIDES: Guides = { x: null, y: null };

export interface Snapped {
  placement: Placement;
  guides: Guides;
}

/** A coordinate that lands on a snap line, and how far it has to shift to get there. */
interface Hit {
  shift: number;
  at: number;
}

/** The frame line (an edge or the center) closest to any of `values`, if one is within `distance`. */
function nearestLine(values: readonly number[], length: number, distance: number): Hit | null {
  let best: Hit | null = null;
  for (const value of values) {
    for (const line of [0, length / 2, length]) {
      const shift = line - value;
      if (Math.abs(shift) <= distance && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at: line };
    }
  }
  return best;
}

/**
 * Snaps the picture to the frame's edges and center lines when within `distance` (project pixels).
 * Moving snaps the rotated picture's bounding box and center. Resizing snaps the dragged edges, but
 * only while the picture is turned by a multiple of 90°, when its edges are parallel to the lines.
 */
export function snapPlacement(gesture: Gesture, p: Placement, unit: Size, frame: Size, distance: number): Snapped {
  if (gesture.kind === "move") return snapMove(p, unit, frame, distance);
  if (gesture.kind === "resize") return snapResize(gesture.hx, gesture.hy, p, unit, frame, distance);
  return { placement: p, guides: NO_GUIDES };
}

function snapMove(p: Placement, unit: Size, frame: Size, distance: number): Snapped {
  const [w, h] = [unit.width * p.scaleX, unit.height * p.scaleY];
  const [cos, sin] = [Math.abs(Math.cos(radians(p.rotation))), Math.abs(Math.sin(radians(p.rotation)))];
  const [halfX, halfY] = [(w * cos + h * sin) / 2, (w * sin + h * cos) / 2];
  const hitX = nearestLine([p.x - halfX, p.x, p.x + halfX], frame.width, distance);
  const hitY = nearestLine([p.y - halfY, p.y, p.y + halfY], frame.height, distance);
  return {
    placement: { ...p, x: p.x + (hitX?.shift ?? 0), y: p.y + (hitY?.shift ?? 0) },
    guides: { x: hitX?.at ?? null, y: hitY?.at ?? null },
  };
}

interface EdgeHit {
  hit: Hit;
  /** Whether the edge lies on a vertical line (it moves along the frame's x axis). */
  vertical: boolean;
  /** The picture size along the edge's own axis grows by this factor to land on the line. */
  factor: number;
  axis: "width" | "height";
}

function snapResize(hx: -1 | 0 | 1, hy: -1 | 0 | 1, p: Placement, unit: Size, frame: Size, distance: number): Snapped {
  const unchanged = { placement: p, guides: NO_GUIDES };
  const quarterTurns = p.rotation / 90;
  if (Math.abs(quarterTurns - Math.round(quarterTurns)) > 1e-6) return unchanged;
  const size = { width: unit.width * p.scaleX, height: unit.height * p.scaleY };

  const edgeHit = (axis: EdgeHit["axis"], local: Point): EdgeHit | null => {
    const outward = rotate(local, p.rotation);
    const vertical = Math.abs(outward.x) > 0.5;
    const sign = Math.sign(vertical ? outward.x : outward.y);
    const position = (vertical ? p.x : p.y) + (sign * size[axis]) / 2;
    const hit = nearestLine([position], vertical ? frame.width : frame.height, distance);
    return hit && { hit, vertical, axis, factor: 1 + (sign * hit.shift) / size[axis] };
  };
  const hits = [hx ? edgeHit("width", { x: hx, y: 0 }) : null, hy ? edgeHit("height", { x: 0, y: hy }) : null].filter((h) => h !== null);
  const best = hits.reduce<EdgeHit | null>((a, b) => (!a || Math.abs(b.hit.shift) < Math.abs(a.hit.shift) ? b : a), null);
  if (!best) return unchanged;

  // A corner keeps the X/Y ratio, so both sides grow; an edge stretches only its own axis.
  const corner = hx !== 0 && hy !== 0;
  const w = size.width * (corner || best.axis === "width" ? best.factor : 1);
  const h = size.height * (corner || best.axis === "height" ? best.factor : 1);
  if (Math.min(w, h) < MIN_SIZE) return unchanged;
  return { placement: resized(p, unit, hx, hy, w, h), guides: best.vertical ? { x: best.hit.at, y: null } : { x: null, y: best.hit.at } };
}
