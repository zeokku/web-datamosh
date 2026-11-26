import { useEffect, useRef } from "preact/hooks";
import { busy, clipById, laneLength, playhead, playing, setHead, settings, view } from "../state/store.ts";
import { attachPreview, togglePlay } from "./playback.ts";

const formatTime = (frame: number, fps: number) => {
  const seconds = frame / fps;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;
};

export function Preview() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const project = settings.value!;
  useEffect(() => attachPreview(canvas.current!), []);

  const lane = view.value;
  const length = laneLength(lane);
  const step = (delta: number) => setHead(lane, playhead.value + delta);
  const title = lane.lane === "output" ? "Output (moshed)" : `Source: ${clipById(lane.clipId)?.name ?? ""}`;

  return (
    <section class="preview">
      <div class="preview-stage">
        <canvas ref={canvas} width={project.width} height={project.height} style={{ aspectRatio: `${project.width} / ${project.height}` }} />
        {busy.value && <div class="busy">{busy.value}</div>}
      </div>
      <div class="transport">
        <span class="preview-title">{title}</span>
        <button onClick={() => step(-1)} title="Previous frame (←)">
          ◀︎
        </button>
        <button class="play" onClick={togglePlay} disabled={length === 0} title="Play / pause (Space)">
          {playing.value ? "❚❚" : "▶"}
        </button>
        <button onClick={() => step(1)} title="Next frame (→)">
          ▶︎
        </button>
        <span class="timecode">
          {formatTime(playhead.value, project.fps)} · frame {length ? playhead.value : "–"} / {Math.max(0, length - 1)}
        </span>
      </div>
    </section>
  );
}
