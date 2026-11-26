import type { FrameKind } from "../h264/frame.ts";
import type { Edit, EncodedFrame, Segment, SourceClip } from "../state/types.ts";

export interface OutputFrame {
  frame: EncodedFrame;
  segmentId: string;
  clipId: string;
  /** Source frame index in the clip. */
  source: number;
  /** 0 for the frame itself, 1…N for bloom copies. */
  copy: number;
  copies: number;
  edit: Edit["kind"] | null;
}

export interface SegmentSpan {
  segment: Segment;
  /** Output frame range `[start, end)`. */
  start: number;
  end: number;
}

/** A run of output frames whose audio comes from one contiguous source range, stretched to fit. */
export interface AudioPiece {
  clipId: string;
  /** Source range in frames (fractional for bloom copies). */
  srcStart: number;
  srcEnd: number;
  outStart: number;
  outEnd: number;
}

/** A deleted source frame, shown as a marker before output frame `at`. */
export interface Deletion {
  segmentId: string;
  source: number;
  at: number;
}

export interface Layout {
  frames: OutputFrame[];
  spans: SegmentSpan[];
  deletions: Deletion[];
  audio: AudioPiece[];
  /** Why the output can't be decoded, if it can't. */
  error: string | null;
}

export const isKeyframe = (kind: FrameKind): boolean => kind === "idr";

/** Flattens the output track and its edits into the frame sequence that gets decoded and exported. */
export function buildLayout(segments: readonly Segment[], clips: readonly SourceClip[]): Layout {
  const frames: OutputFrame[] = [];
  const spans: SegmentSpan[] = [];
  const audio: AudioPiece[] = [];
  const deletions: Deletion[] = [];

  for (const segment of segments) {
    const clip = clips.find((c) => c.id === segment.clipId);
    if (!clip) continue;
    const start = frames.length;
    for (let source = segment.in; source < Math.min(segment.out, clip.frames.length); source++) {
      const edit = segment.edits[source];
      if (edit?.kind === "delete") {
        deletions.push({ segmentId: segment.id, source, at: frames.length });
        continue;
      }
      const frame = edit?.kind === "keyframe" ? edit.frame : clip.frames[source]!;
      const copies = edit?.kind === "duplicate" ? edit.count : 0;
      for (let copy = 0; copy <= copies; copy++) {
        const srcStart = source + copy / (copies + 1);
        addAudio(audio, { clipId: clip.id, srcStart, srcEnd: source + (copy + 1) / (copies + 1), outStart: frames.length, outEnd: frames.length + 1 });
        frames.push({ frame, segmentId: segment.id, clipId: clip.id, source, copy, copies, edit: edit?.kind ?? null });
      }
    }
    spans.push({ segment, start, end: frames.length });
  }

  const first = frames[0];
  const error = first && !isKeyframe(first.frame.kind) ? "The output must start with a keyframe." : null;
  return { frames, spans, deletions, audio, error };
}

const EPSILON = 1e-9;

/** Whether `next` starts where `prev` ends in the same clip, so no crossfade is needed between them. */
export const continues = (prev: AudioPiece, next: AudioPiece): boolean =>
  prev.clipId === next.clipId && Math.abs(prev.srcEnd - next.srcStart) < EPSILON;

/** Extends the previous piece when the new frame continues it at the same speed. */
function addAudio(pieces: AudioPiece[], next: AudioPiece): void {
  const last = pieces.at(-1);
  const speed = (p: AudioPiece) => (p.srcEnd - p.srcStart) / (p.outEnd - p.outStart);
  if (last && continues(last, next) && Math.abs(speed(last) - speed(next)) < EPSILON) {
    last.srcEnd = next.srcEnd;
    last.outEnd = next.outEnd;
    return;
  }
  pieces.push(next);
}

/** The keyframe at or before `index`, where decoding has to start. */
export function keyframeBefore(kinds: readonly FrameKind[], index: number): number {
  for (let i = Math.min(index, kinds.length - 1); i > 0; i--) if (isKeyframe(kinds[i]!)) return i;
  return 0;
}
