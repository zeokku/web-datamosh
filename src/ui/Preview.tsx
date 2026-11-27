import type { ComponentChildren, RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { busy, laneLength, playhead, playing, setHead, settings, sourceClip, view } from "../state/store.ts";
import type { View } from "../state/types.ts";
import { attachPreview, selectLane, togglePlay } from "./playback.ts";
import { PlacementOverlay } from "./PlacementOverlay.tsx";

const formatTime = (frame: number, fps: number) => {
  const seconds = frame / fps;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;
};

export function Preview() {
  const outputCanvas = useRef<HTMLCanvasElement>(null);
  const sourceCanvas = useRef<HTMLCanvasElement>(null);
  const project = settings.value!;
  useEffect(() => attachPreview(outputCanvas.current!, sourceCanvas.current!), []);

  const lane = view.value;
  const length = laneLength(lane);
  const step = (delta: number) => setHead(lane, playhead.value + delta);
  const clip = sourceClip.value;

  return (
    <section class="preview">
      <div class="preview-panes">
        <Pane canvas={outputCanvas} lane={{ lane: "output" }} label="Output (moshed)">
          <PlacementOverlay frame={outputCanvas} />
        </Pane>
        <Pane canvas={sourceCanvas} lane={clip && { lane: "clip", clipId: clip.id }} label={clip ? `Source: ${clip.name}` : "No source clip"} />
        {busy.value && <div class="busy">{busy.value}</div>}
      </div>
      <div class="transport">
        <button onClick={() => step(-1)} title="Previous frame (←)">
          ◀︎
        </button>
        <button class="play" onClick={togglePlay} disabled={length === 0} title="Play / stop and return (Space) · pause here (Enter)">
          {playing.value ? "❚❚" : "▶"}
        </button>
        <button onClick={() => step(1)} title="Next frame (→)">
          ▶︎
        </button>
        <span class="spacer" />
        <span class="timecode">
          {formatTime(playhead.value, project.fps)} · frame {length ? playhead.value : "–"} / {Math.max(0, length - 1)}
        </span>
      </div>
    </section>
  );
}

function Pane({ canvas, lane, label, children }: { canvas: RefObject<HTMLCanvasElement | null>; lane: View | null; label: string; children?: ComponentChildren }) {
  const project = settings.value!;
  const current = view.value;
  const active = lane !== null && (lane.lane === "output" ? current.lane === "output" : current.lane === "clip" && current.clipId === lane.clipId);
  return (
    <div class={`preview-stage${active ? " active" : ""}`} onClick={() => lane && !active && selectLane(lane)}>
      <canvas ref={canvas} width={project.width} height={project.height} style={{ aspectRatio: `${project.width} / ${project.height}` }} />
      {children}
      <span class="pane-label" title={label}>
        {label}
      </span>
    </div>
  );
}
