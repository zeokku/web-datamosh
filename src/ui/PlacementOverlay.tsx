import type { RefObject, TargetedPointerEvent, TargetedWheelEvent } from "preact";
import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { baseScale, drawLayer, layerSize } from "../media/draw.ts";
import { settings } from "../state/store.ts";
import type { KeyframeLayer } from "../state/types.ts";
import { applyGesture, type Gesture, type Guides, NO_GUIDES, type Point, scaleBy, snapPlacement } from "./gesture.ts";
import { commitDraft, placementDraft, setDraft, shownLayer } from "./placement.ts";
import { trackPointer } from "./pointer.ts";

const SIDES = [-1, 0, 1] as const;
const HANDLES = SIDES.flatMap((hy) => SIDES.map((hx) => ({ hx, hy }))).filter(({ hx, hy }) => hx || hy);
const CURSORS: Record<string, string> = { "-1,-1": "nwse-resize", "1,1": "nwse-resize", "1,-1": "nesw-resize", "-1,1": "nesw-resize", "0,-1": "ns-resize", "0,1": "ns-resize", "-1,0": "ew-resize", "1,0": "ew-resize" };
/** Wheel pause after which a wheel zoom is committed, so one spin is one undo step and one encode. */
const WHEEL_COMMIT_DELAY = 300;
/** Screen distance within which the picture snaps to the frame's edges and center lines. */
const SNAP_PIXELS = 8;
/** Pointer and wheel sensitivity while Ctrl is held, for fine adjustments. */
const FINE = 0.2;

/** Ctrl (Cmd on macOS) turns off snapping and slows the gesture down. */
const isFine = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => e.ctrlKey || e.metaKey;

/** The frame lines the picture currently snaps to, shown during a gesture. */
const guides = signal<Guides>(NO_GUIDES);

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The canvas's box within its stage, kept current as the stage resizes. */
function useCanvasBox(canvas: RefObject<HTMLCanvasElement | null>): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const element = canvas.current!;
    const measure = () => setBox({ left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    return () => observer.disconnect();
  }, []);
  return box;
}

let wheelTimer: ReturnType<typeof setTimeout> | undefined;

/** Handles for moving, scaling and rotating a positionable keyframe's picture, over the output preview. */
export function PlacementOverlay({ frame }: { frame: RefObject<HTMLCanvasElement | null> }) {
  const box = useCanvasBox(frame);
  const area = useRef<HTMLDivElement>(null);
  const layer = shownLayer.value;
  const project = settings.value!;
  if (!layer || !box) return null;

  const toProject = (e: { clientX: number; clientY: number }): Point => {
    const rect = area.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * project.width, y: ((e.clientY - rect.top) / rect.height) * project.height };
  };

  const begin = (gesture: Gesture) => (e: TargetedPointerEvent<HTMLElement>) => {
    const current = shownLayer.value;
    if (e.button !== 0 || !current) return;
    e.stopPropagation();
    const base = baseScale(project, current.image);
    const start = { placement: current.placement, unit: { width: current.image.width * base, height: current.image.height * base }, pointer: toProject(e) };
    const snapDistance = (SNAP_PIXELS * project.width) / area.current!.getBoundingClientRect().width;
    // The gesture follows a virtual pointer that moves slower while Ctrl is held, so toggling Ctrl mid-drag doesn't jump.
    let pointer = start.pointer;
    let last = start.pointer;
    trackPointer(
      e,
      (move) => {
        const now = toProject(move);
        const fine = isFine(move);
        const speed = fine ? FINE : 1;
        pointer = { x: pointer.x + (now.x - last.x) * speed, y: pointer.y + (now.y - last.y) * speed };
        last = now;
        const placement = applyGesture(gesture, start, pointer, move.shiftKey);
        const snapped = fine ? { placement, guides: NO_GUIDES } : snapPlacement(gesture, placement, start.unit, project, snapDistance);
        guides.value = snapped.guides;
        setDraft({ placement: snapped.placement });
      },
      () => {
        guides.value = NO_GUIDES;
        void commitDraft();
      },
    );
  };

  const onWheel = (e: TargetedWheelEvent<HTMLElement>) => {
    const current = shownLayer.value;
    if (!current) return;
    e.preventDefault();
    setDraft({ placement: scaleBy(current.placement, Math.exp(-e.deltaY * 0.002 * (isFine(e) ? FINE : 1))) });
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => void commitDraft(), WHEEL_COMMIT_DELAY);
  };

  const { x, y, rotation } = layer.placement;
  const size = layerSize(project, layer);
  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  const drafting = placementDraft.value?.layer === layer;

  return (
    <div class="placement" ref={area} style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}>
      {drafting && <DraftCanvas layer={layer} />}
      {guides.value.x !== null && <div class="placement-guide vertical" style={{ left: percent(guides.value.x, project.width) }} />}
      {guides.value.y !== null && <div class="placement-guide horizontal" style={{ top: percent(guides.value.y, project.height) }} />}
      <div
        class="placement-box"
        title="Drag to move, wheel to scale; corners keep the ratio, edges stretch one axis. Snaps to the frame's edges and center; hold Ctrl for fine control without snapping"
        style={{
          left: percent(x - size.width / 2, project.width),
          top: percent(y - size.height / 2, project.height),
          width: percent(size.width, project.width),
          height: percent(size.height, project.height),
          transform: `rotate(${rotation}deg)`,
        }}
        onPointerDown={begin({ kind: "move" })}
        onWheel={onWheel}
      >
        {HANDLES.map(({ hx, hy }) => (
          <span
            key={`${hx},${hy}`}
            class="placement-handle"
            style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%`, cursor: CURSORS[`${hx},${hy}`] }}
            onPointerDown={begin({ kind: "resize", hx, hy })}
          />
        ))}
        <span class="placement-rotate" title="Rotate (Shift snaps to 15°)" onPointerDown={begin({ kind: "rotate" })} />
      </div>
    </div>
  );
}

/** The composed keyframe as it will be encoded, drawn while the real one is out of date. */
function DraftCanvas({ layer }: { layer: KeyframeLayer }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const project = settings.value!;
  useEffect(() => drawLayer(canvas.current!.getContext("2d")!, project, layer), [layer]);
  return <canvas ref={canvas} class="placement-draft" width={project.width} height={project.height} />;
}
