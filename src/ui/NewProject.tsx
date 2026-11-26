import { useState } from "preact/hooks";
import { createProject } from "../state/project.ts";
import { busy } from "../state/store.ts";
import type { KeyframeMode, ProjectSettings, ScaleMode } from "../state/types.ts";

const PRESETS = [
  { label: "720p", width: 1280, height: 720 },
  { label: "1080p", width: 1920, height: 1080 },
  { label: "480p", width: 854, height: 480 },
  { label: "Vertical 1080×1920", width: 1080, height: 1920 },
  { label: "Square 1080", width: 1080, height: 1080 },
];
const FRAME_RATES = [24, 25, 30, 60];

/** H.264 in 4:2:0 needs even dimensions. */
const even = (value: number) => Math.max(16, Math.round(value / 2) * 2);

export function NewProject() {
  const [project, setProject] = useState<ProjectSettings>({ width: 1280, height: 720, fps: 30, scale: "fit", keyframes: "source" });
  const update = (patch: Partial<ProjectSettings>) => setProject({ ...project, ...patch });
  const preset = PRESETS.find((p) => p.width === project.width && p.height === project.height)?.label ?? "custom";

  return (
    <div class="dialog-backdrop">
      <form
        class="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void createProject(project);
        }}
      >
        <h1>New datamosh project</h1>
        <p class="hint">Every imported video is re-encoded once to this format, so keyframes and motion frames can be swapped between clips.</p>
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
            <input type="number" step={2} min={16} max={4096} value={project.width} onChange={(e) => update({ width: even(Number(e.currentTarget.value)) })} />
          </label>
          <label>
            Height
            <input type="number" step={2} min={16} max={4096} value={project.height} onChange={(e) => update({ height: even(Number(e.currentTarget.value)) })} />
          </label>
        </div>
        <label>
          Frame rate
          <select value={project.fps} onChange={(e) => update({ fps: Number(e.currentTarget.value) })}>
            {FRAME_RATES.map((fps) => (
              <option key={fps} value={fps}>
                {fps} fps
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
  );
}
