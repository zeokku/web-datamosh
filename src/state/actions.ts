import { isKeyframe, type OutputFrame, type SegmentSpan } from "../engine/layout.ts";
import { decodeFrame } from "../media/decode.ts";
import { frameBitmap, layerFrame, newLayer, thumbnail } from "../media/draw.ts";
import { encodeKeyframe } from "../media/encoder.ts";
import { importClip } from "../media/normalize.ts";
import { commit } from "./history.ts";
import { clipById, clips, codec, imports, layout, notify, output, settings, view, withBusy } from "./store.ts";
import type { Edit, KeyframeEdit, KeyframeLayer, Marks, Segment, SourceClip } from "./types.ts";

const required = <T>(value: T | null, what: string): T => {
  if (value === null) throw new Error(`No ${what} yet.`);
  return value;
};

export async function importFiles(files: readonly File[]): Promise<void> {
  const project = required(settings.value, "project");
  const setup = required(codec.value, "encoder");
  for (const file of files) {
    const id = crypto.randomUUID();
    imports.value = [...imports.value, { id, name: file.name, progress: 0 }];
    const update = (progress: number) => (imports.value = imports.value.map((i) => (i.id === id ? { ...i, progress } : i)));
    try {
      const imported = await importClip(file, project, setup, update);
      const hue = (clips.value.length * 137 + 200) % 360;
      clips.value = [...clips.value, { id, name: file.name, hue, marks: { in: null, out: null }, ...imported }];
      if (output.value.length === 0) await addSegment(id, 0, imported.frames.length);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    } finally {
      imports.value = imports.value.filter((i) => i.id !== id);
    }
  }
}

export function removeClip(id: string): void {
  if (output.value.some((segment) => segment.clipId === id)) {
    notify("Remove the clip's segments from the output first.", true);
    return;
  }
  clips.value = clips.value.filter((clip) => clip.id !== id);
  const current = view.value;
  if (current.lane === "clip" && current.clipId === id) view.value = { lane: "output" };
}

export function setMarks(clipId: string, marks: Marks): void {
  clips.value = clips.value.map((clip) => (clip.id === clipId ? { ...clip, marks } : clip));
}

/** The clip's in/out range, or the whole clip when no marks are set. */
export function markedRange(clip: SourceClip): [number, number] {
  const start = clip.marks.in ?? 0;
  const end = clip.marks.out ?? clip.frames.length;
  return start < end ? [start, end] : [0, clip.frames.length];
}

export async function addSegment(clipId: string, start: number, end: number, at = output.value.length): Promise<void> {
  const segment = await withStartKeyframe({ id: crypto.randomUUID(), clipId, in: start, out: end, edits: {} });
  if (segment) commit(output.value.toSpliced(at, 0, segment));
}

/** Commits a trimmed segment; a new in-point inside a GOP gets a keyframe so the cut stays clean. */
export async function trimSegment(id: string, start: number, end: number): Promise<void> {
  const segment = output.value.find((s) => s.id === id);
  if (!segment || (segment.in === start && segment.out === end)) return;
  const trimmed = await withStartKeyframe({ ...segment, in: start, out: end });
  if (trimmed) commit(output.value.map((s) => (s.id === id ? trimmed : s)));
}

export function moveSegment(id: string, to: number): void {
  const from = output.value.findIndex((s) => s.id === id);
  if (from < 0 || from === to || from + 1 === to) return;
  const segment = output.value[from]!;
  const without = output.value.toSpliced(from, 1);
  commit(without.toSpliced(to > from ? to - 1 : to, 0, segment));
}

export function removeSegment(id: string): void {
  commit(output.value.filter((s) => s.id !== id));
}

export interface FrameTarget {
  frame: OutputFrame;
  span: SegmentSpan;
  clip: SourceClip;
  /** The clip's own frame at this position, before edits. */
  original: SourceClip["frames"][number];
}

export function frameTarget(index: number): FrameTarget | null {
  const frame = layout.value.frames[index];
  if (!frame) return null;
  const span = layout.value.spans.find((s) => s.segment.id === frame.segmentId)!;
  const clip = clipById(frame.clipId)!;
  return { frame, span, clip, original: clip.frames[frame.source]! };
}

/**
 * Removes a keyframe so the following P-frames move the previous picture's pixels. A keyframe this
 * app inserted is reverted to the clip's own P-frame; a keyframe of the clip itself is dropped.
 */
export function deleteKeyframe(index: number): void {
  const target = frameTarget(index);
  if (!target || !isKeyframe(target.frame.frame.kind)) return;
  if (index === 0) {
    notify("The first frame must stay a keyframe — a stream can't start with motion data.", true);
    return;
  }
  const revert = target.frame.edit === "keyframe" && !isKeyframe(target.original.kind);
  setEdit(target.span.segment.id, target.frame.source, revert ? null : { kind: "delete" });
}

/** Repeats a P-frame `count` extra times, so its motion keeps pushing pixels (bloom). */
export function duplicateFrame(index: number, count: number): void {
  const target = frameTarget(index);
  if (!target || isKeyframe(target.frame.frame.kind)) return;
  setEdit(target.span.segment.id, target.frame.source, count > 0 ? { kind: "duplicate", count } : null);
}

export function restoreFrame(segmentId: string, source: number): void {
  setEdit(segmentId, source, null);
}

/** Turns an output frame into a keyframe of the clip's own clean picture. */
export async function makeKeyframe(index: number): Promise<void> {
  const target = frameTarget(index);
  if (!target) return;
  await insertKeyframe(target, "Keyframe", () => decodeFrame(required(codec.value, "encoder"), target.clip.frames, target.frame.source));
}

/** Replaces an output frame with a positionable keyframe made from any frame of any clip. */
export async function replaceWithClipFrame(index: number, clipId: string, source: number): Promise<void> {
  const target = frameTarget(index);
  const clip = clipById(clipId);
  if (!target || !clip) return;
  await insertKeyframe(target, `${clip.name} #${source}`, async () => {
    const image = await frameBitmap(await decodeFrame(required(codec.value, "encoder"), clip.frames, source));
    return newLayer(image, required(settings.value, "project"));
  });
}

/** Replaces an output frame with a positionable keyframe made from an image file. */
export async function replaceWithImage(index: number, file: File): Promise<void> {
  const target = frameTarget(index);
  if (!target) return;
  await insertKeyframe(target, file.name, async () => newLayer(await createImageBitmap(file), required(settings.value, "project")));
}

/** Encodes a picture (fixed pixels, or a layer that stays positionable) as the keyframe edit of the target frame. */
async function insertKeyframe(target: FrameTarget, label: string, picture: () => Promise<VideoFrame | KeyframeLayer>): Promise<void> {
  await withBusy("Encoding keyframe…", async () => {
    const result = await picture();
    const edit = result instanceof VideoFrame ? await keyframeEdit(result, label) : await layerEdit(result, label);
    setEdit(target.span.segment.id, target.frame.source, edit);
  });
}

export type LayerChange = Partial<Pick<KeyframeLayer, "placement" | "opacity" | "backdrop">>;

/** The positionable keyframe edit at a segment's source frame, if there is one. */
export function layerEditAt(segmentId: string, source: number): (KeyframeEdit & { layer: KeyframeLayer }) | null {
  const edit = output.value.find((s) => s.id === segmentId)?.edits[source];
  return edit?.kind === "keyframe" && edit.layer ? { ...edit, layer: edit.layer } : null;
}

/** Latest `updateLayer` request per frame, so a slow encode can't overwrite a newer placement. */
const layerRequests = new Map<string, number>();

/** Places a positionable keyframe's picture again and re-encodes it, as one undo step. */
export async function updateLayer(segmentId: string, source: number, change: LayerChange): Promise<void> {
  const current = layerEditAt(segmentId, source);
  if (!current) return;
  const key = `${segmentId}:${source}`;
  const request = (layerRequests.get(key) ?? 0) + 1;
  layerRequests.set(key, request);
  try {
    const layer = { ...current.layer, ...change };
    if (layer.backdrop === "frame" && !layer.backdropFrame) layer.backdropFrame = await cleanFrame(segmentId, source);
    const edit = await layerEdit(layer, current.label);
    // Skip if a newer request was made, or the edit was restored or replaced (undo, restore) meanwhile.
    if (layerRequests.get(key) !== request || layerEditAt(segmentId, source)?.layer.image !== current.layer.image) return;
    setEdit(segmentId, source, edit);
  } catch (error) {
    notify(error instanceof Error ? error.message : String(error), true);
  }
}

/** The clean picture of a segment's source frame, for the "frame" backdrop. */
async function cleanFrame(segmentId: string, source: number): Promise<ImageBitmap> {
  const clip = clipById(output.value.find((s) => s.id === segmentId)?.clipId ?? "");
  if (!clip) throw new Error("The segment's clip is gone.");
  return frameBitmap(await decodeFrame(required(codec.value, "encoder"), clip.frames, source));
}

const layerEdit = (layer: KeyframeLayer, label: string): Promise<KeyframeEdit> => {
  const project = required(settings.value, "project");
  return keyframeEdit(layerFrame(project, layer), label, layer);
};

/** Encodes `pixels` as a keyframe edit and closes the frame. */
async function keyframeEdit(pixels: VideoFrame, label: string, layer?: KeyframeLayer): Promise<KeyframeEdit> {
  try {
    const thumb = await thumbnail(pixels, required(settings.value, "project"));
    const frame = await encodeKeyframe(required(codec.value, "encoder"), pixels);
    return { kind: "keyframe", frame, thumb, label, ...(layer && { layer }) };
  } finally {
    pixels.close();
  }
}

async function withStartKeyframe(segment: Segment): Promise<Segment | undefined> {
  const clip = clipById(segment.clipId);
  if (!clip || isKeyframe(clip.frames[segment.in]!.kind) || segment.edits[segment.in]) return segment;
  return withBusy("Encoding keyframe for the cut…", async () => {
    const pixels = await decodeFrame(required(codec.value, "encoder"), clip.frames, segment.in);
    const edit = await keyframeEdit(pixels, "Clean cut");
    return { ...segment, edits: { ...segment.edits, [segment.in]: edit } };
  });
}

/** Looks the segment up by id, since an async edit may finish after other changes to the output. */
function setEdit(segmentId: string, source: number, edit: Edit | null): void {
  commit(
    output.value.map((segment) => {
      if (segment.id !== segmentId) return segment;
      const { [source]: _, ...rest } = segment.edits;
      return { ...segment, edits: edit ? { ...rest, [source]: edit } : rest };
    }),
  );
}
