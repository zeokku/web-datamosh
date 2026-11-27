import { useEffect } from "preact/hooks";
import { formatFps } from "../media/probe.ts";
import { deleteKeyframe, importFiles, makeKeyframe, setMarks } from "../state/actions.ts";
import { canRedo, canUndo, redo, undo } from "../state/history.ts";
import { exportProject } from "../state/project.ts";
import { busy, clipById, layout, notice, playhead, setHead, settings, view } from "../state/store.ts";
import { ContextMenu } from "./ContextMenu.tsx";
import { drag } from "./dnd.ts";
import { download, droppedVideos, pickFiles, VIDEO_TYPES } from "./files.ts";
import { Guide } from "./Guide.tsx";
import { guideOpen, openGuide, showGuideOnce } from "./guideState.ts";
import { Inspector } from "./Inspector.tsx";
import { togglePause, togglePlay } from "./playback.ts";
import { Preview } from "./Preview.tsx";
import { Timeline } from "./Timeline.tsx";
import { fitZoom, maxZoom, pxPerFrame, setZoom } from "./timelineState.ts";

export function Editor() {
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    showGuideOnce();
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const project = settings.value!;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const files = droppedVideos(e);
    if (files.length) void importFiles(files);
  };

  const exportVideo = async () => {
    const blob = await exportProject();
    if (blob) download(blob, `datamosh-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.mp4`);
  };

  return (
    <div class="editor" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <header class="toolbar">
        <strong class="brand">datamosh</strong>
        <span class="project-info">
          {project.width}×{project.height} · {formatFps(project.fps)} fps · {project.scale}
        </span>
        <button onClick={async () => importFiles(await pickFiles(VIDEO_TYPES, true))}>Import video…</button>
        <button onClick={undo} disabled={!canUndo()} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button onClick={redo} disabled={!canRedo()} title="Redo (Ctrl+Shift+Z)">
          Redo
        </button>
        <label class="zoom" title="Zoom (Alt+wheel, + / −)">
          Zoom
          <input
            type="range"
            min={Math.log2(fitZoom.value)}
            max={Math.log2(maxZoom.value)}
            step={0.01}
            value={Math.log2(pxPerFrame.value)}
            onInput={(e) => setZoom(2 ** Number(e.currentTarget.value))}
          />
        </label>
        <span class="spacer" />
        <button onClick={openGuide} title="Guide (?)">
          Guide
        </button>
        <button class="primary" onClick={exportVideo} disabled={!!busy.value || !!layout.value.error || layout.value.frames.length === 0}>
          Export MP4
        </button>
      </header>
      <main class="workspace">
        <Preview />
        <Inspector />
      </main>
      <Timeline />
      <ContextMenu />
      {guideOpen.value && <Guide />}
      {drag.value && (
        <div class="drag-ghost" style={{ left: `${drag.value.x + 12}px`, top: `${drag.value.y + 12}px` }}>
          {drag.value.payload.label}
          {!drag.value.target && <em> — drop on the output track</em>}
        </div>
      )}
      {notice.value && (
        <div class={`notice${notice.value.error ? " error" : ""}`} onClick={() => (notice.value = null)}>
          {notice.value.text}
        </div>
      )}
    </div>
  );
}

function onKey(e: KeyboardEvent): void {
  // The modal guide doesn't stop keydown reaching window, so Space would still toggle playback.
  if (guideOpen.value) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
  const action = shortcut(e);
  if (!action) return;
  e.preventDefault();
  action();
}

/** The keyframe after (1) or before (-1) the playhead in the previewed lane. */
function adjacentKeyframe(direction: 1 | -1): number {
  const lane = view.value;
  const kinds = lane.lane === "output" ? layout.value.frames.map((f) => f.frame.kind) : (clipById(lane.clipId)?.frames.map((f) => f.kind) ?? []);
  for (let i = playhead.value + direction; i >= 0 && i < kinds.length; i += direction) if (kinds[i] === "idr") return i;
  return playhead.value;
}

function shortcut(e: KeyboardEvent): (() => void) | null {
  const lane = view.value;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === "z") return e.shiftKey ? redo : undo;
    return key === "y" ? redo : null;
  }
  switch (key) {
    case " ":
      return togglePlay;
    case "enter":
      return togglePause;
    case "?":
      return openGuide;
    case "arrowleft":
      return () => setHead(lane, e.shiftKey ? adjacentKeyframe(-1) : playhead.value - 1);
    case "arrowright":
      return () => setHead(lane, e.shiftKey ? adjacentKeyframe(1) : playhead.value + 1);
    case "+":
    case "=":
      return () => setZoom(pxPerFrame.value * 1.5);
    case "-":
      return () => setZoom(pxPerFrame.value / 1.5);
  }
  if (lane.lane === "output") {
    if (key === "delete" || key === "backspace") return () => deleteKeyframe(playhead.value);
    return key === "k" ? () => void makeKeyframe(playhead.value) : null;
  }
  const clip = clipById(lane.clipId);
  if (!clip) return null;
  if (key === "i") return () => setMarks(clip.id, { ...clip.marks, in: playhead.value });
  return key === "o" ? () => setMarks(clip.id, { ...clip.marks, out: playhead.value + 1 }) : null;
}
