import type { RefObject, TargetedPointerEvent, TargetedWheelEvent } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { baseScale, drawLayer, layerSize } from "../media/draw.ts";
import { settings } from "../state/store.ts";
import type { KeyframeLayer } from "../state/types.ts";
import { applyGesture, type Gesture, type Point, scaleBy } from "./gesture.ts";
import { commitDraft, placementDraft, setDraft, shownLayer } from "./placement.ts";
import { trackPointer } from "./pointer.ts";

const SIDES = [-1, 0, 1] as const;
const HANDLES = SIDES.flatMap((hy) => SIDES.map((hx) => ({ hx, hy }))).filter(({ hx, hy }) => hx || hy);
const CURSORS: Record<string, string> = { "-1,-1": "nwse-resize", "1,1": "nwse-resize", "1,-1": "nesw-resize", "-1,1": "nesw-resize", "0,-1": "ns-resize", "0,1": "ns-resize", "-1,0": "ew-resize", "1,0": "ew-resize" };
/** Wheel pause after which a wheel zoom is committed, so one spin is one undo step and one encode. */
const WHEEL_COMMIT_DELAY = 300;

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
    trackPointer(
      e,
      (move) => setDraft({ placement: applyGesture(gesture, start, toProject(move), move.shiftKey) }),
      () => void commitDraft(),
    );
  };

  const onWheel = (e: TargetedWheelEvent<HTMLElement>) => {
    const current = shownLayer.value;
    if (!current) return;
    e.preventDefault();
    setDraft({ placement: scaleBy(current.placement, Math.exp(-e.deltaY * 0.002)) });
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
      <div
        class="placement-box"
        title="Drag to move, wheel to scale; corners keep the ratio, edges stretch one axis"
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
