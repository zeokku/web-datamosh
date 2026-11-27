import type { TargetedDragEvent } from "preact";
import demoUrl from "../demo.mp4";
import { useState } from "preact/hooks";
import { even, formatFps, MAX_SIZE, probeVideo } from "../media/probe.ts";
import { createProject } from "../state/project.ts";
import { busy, notify } from "../state/store.ts";
import type { KeyframeMode, ProjectSettings, ScaleMode } from "../state/types.ts";
import { droppedVideos } from "./files.ts";

const PRESETS = [
  { label: "720p", width: 1280, height: 720 },
  { label: "1080p", width: 1920, height: 1080 },
  { label: "480p", width: 854, height: 480 },
  { label: "Vertical 1080×1920", width: 1080, height: 1920 },
  { label: "Square 1080", width: 1080, height: 1080 },
];
const FRAME_RATES = [24, 25, 30, 60];

export function NewProject() {
  const [project, setProject] = useState<ProjectSettings>({ width: 1280, height: 720, fps: 30, scale: "fit", keyframes: "source" });
  const update = (patch: Partial<ProjectSettings>) => setProject({ ...project, ...patch });
  const preset = PRESETS.find((p) => p.width === project.width && p.height === project.height)?.label ?? "custom";
  const frameRates = FRAME_RATES.includes(project.fps) ? FRAME_RATES : [...FRAME_RATES, project.fps].sort((a, b) => a - b);
  /** The dropped video, imported once the project is created. */
  const [source, setSource] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const [file] = droppedVideos(e);
    if (!file) return;
    try {
      const { width, height, fps } = await probeVideo(file);
      setProject((current) => ({ ...current, width, height, fps: fps ?? current.fps }));
      setSource(file);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    }
  };
  const onDragLeave = (e: TargetedDragEvent<HTMLDivElement>) => {
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false);
  };

  return (
    <div
      class={`dialog-backdrop${dragging ? " dragging" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div class="home">
        <figure class="demo">
          {/* muted precedes src so Preact sets it before loading: browsers only autoplay muted video. */}
          <video muted autoplay loop playsInline src={demoUrl} aria-label="Datamosh demo: a hand sweeps over a matchbox on a table and the box smears away into the wood" />
          <figcaption>Datamosh videos in your browser: delete, bloom and swap keyframes between clips, then export an MP4 that plays the same everywhere. Nothing is uploaded.</figcaption>
        </figure>
        <form
          class="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            void createProject(project, source ? [source] : []);
          }}
        >
          <h1>New datamosh project</h1>
          <p class="hint">Every imported video is re-encoded once to this format, so keyframes and motion frames can be swapped between clips.</p>
          <div class="drop-source">
            {source ? (
              <>
                <span>
                  Settings from <strong>{source.name}</strong>, imported on create
                </span>
                <button type="button" title="Don't import this video" onClick={() => setSource(null)}>
                  ×
                </button>
              </>
            ) : (
              <span>Drop a video here to use its size and frame rate</span>
            )}
          </div>
          <label>
            Resolution
            <select
              value={preset}
              onChange={(e) => {
                const chosen = PRESETS.find((p) => p.label === e.currentTarget.value);
                if (chosen) update({ width: chosen.width, height: chosen.height });
              }}
            >
              {PRESETS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label} ({p.width}×{p.height})
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>
          <div class="row">
            <label>
              Width
              <input type="number" step={2} min={16} max={MAX_SIZE} value={project.width} onChange={(e) => update({ width: even(Number(e.currentTarget.value)) })} />
            </label>
            <label>
              Height
              <input type="number" step={2} min={16} max={MAX_SIZE} value={project.height} onChange={(e) => update({ height: even(Number(e.currentTarget.value)) })} />
            </label>
          </div>
          <label>
            Frame rate
            <select value={project.fps} onChange={(e) => update({ fps: Number(e.currentTarget.value) })}>
              {frameRates.map((fps) => (
                <option key={fps} value={fps}>
                  {formatFps(fps)} fps{FRAME_RATES.includes(fps) ? "" : " (from video)"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Scaling
            <select value={project.scale} onChange={(e) => update({ scale: e.currentTarget.value as ScaleMode })}>
              <option value="fit">Fit (letterbox)</option>
              <option value="fill">Fill (crop)</option>
            </select>
          </label>
          <label>
            Keyframes on import
            <select value={project.keyframes} onChange={(e) => update({ keyframes: e.currentTarget.value as KeyframeMode })}>
              <option value="source">At the source's keyframes</option>
              <option value="first">First frame only (everything else motion)</option>
            </select>
          </label>
          <button class="primary" type="submit" disabled={!!busy.value}>
            {busy.value ?? "Create project"}
          </button>
        </form>
      </div>
    </div>
  );
}
