import { computed, signal } from "@preact/signals";
import { buildLayout } from "../engine/layout.ts";
import type { ClipImport, CodecSetup, ProjectSettings, Segment, SourceClip, View } from "./types.ts";

export const settings = signal<ProjectSettings | null>(null);
export const codec = signal<CodecSetup | null>(null);
export const clips = signal<readonly SourceClip[]>([]);
export const imports = signal<readonly ClipImport[]>([]);
/** The output track. Change it through `history.commit` so edits can be undone. */
export const output = signal<readonly Segment[]>([]);
/** Uncommitted output while a trim or reorder drag is in progress. */
export const draftOutput = signal<readonly Segment[] | null>(null);

export const view = signal<View>({ lane: "output" });
/** The clip lane selected last, shown in the source preview pane. */
export const sourceClipId = signal<string | null>(null);
/** Playhead per lane, keyed by `laneKey`. */
const heads = signal<Readonly<Record<string, number>>>({});
export const playing = signal(false);
export const busy = signal<string | null>(null);
export const notice = signal<{ text: string; error: boolean } | null>(null);

export const clipById = (id: string): SourceClip | undefined => clips.value.find((clip) => clip.id === id);

/** The clip in the source preview pane: the one selected last, else the first. */
export const sourceClip = computed(() => clips.value.find((clip) => clip.id === sourceClipId.value) ?? clips.value[0] ?? null);

export const layout = computed(() => buildLayout(draftOutput.value ?? output.value, clips.value));

export const laneKey = (lane: View): string => (lane.lane === "output" ? "output" : lane.clipId);

export const laneLength = (lane: View): number =>
  lane.lane === "output" ? layout.value.frames.length : (clipById(lane.clipId)?.frames.length ?? 0);

export const headOf = (lane: View): number => Math.min(heads.value[laneKey(lane)] ?? 0, Math.max(0, laneLength(lane) - 1));

export function setHead(lane: View, frame: number): void {
  const clamped = Math.max(0, Math.min(Math.round(frame), laneLength(lane) - 1));
  heads.value = { ...heads.value, [laneKey(lane)]: clamped };
}

/** The playhead of the lane shown in the preview. */
export const playhead = computed(() => headOf(view.value));

export function notify(text: string, error = false): void {
  notice.value = { text, error };
}

/** Runs `task` with a busy indicator, reporting failures instead of throwing. */
export async function withBusy<T>(label: string, task: () => Promise<T>): Promise<T | undefined> {
  busy.value = label;
  try {
    return await task();
  } catch (error) {
    notify(error instanceof Error ? error.message : String(error), true);
    return undefined;
  } finally {
    busy.value = null;
  }
}
