import type { ParameterSets } from "../h264/avcc.ts";
import type { FrameKind } from "../h264/frame.ts";

export type ScaleMode = "fit" | "fill";
/** Where imports get IDR frames: at the source's keyframes, or only on the first frame (classic mosh prep). */
export type KeyframeMode = "source" | "first";

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  scale: ScaleMode;
  keyframes: KeyframeMode;
}

/** The single encoder setup every clip and keyframe of a project is encoded with, so all share one SPS/PPS. */
export interface CodecSetup {
  encoderConfig: VideoEncoderConfig;
  decoderConfig: VideoDecoderConfig;
  avcc: Uint8Array;
  params: ParameterSets;
}

/** One AVCC access unit. */
export interface EncodedFrame {
  data: Uint8Array;
  kind: FrameKind;
  ref: boolean;
}

/** Stereo PCM; time 0 is the clip's first video frame. */
export interface ClipAudio {
  sampleRate: number;
  channels: [Float32Array, Float32Array];
}

export interface Marks {
  in: number | null;
  out: number | null;
}

export interface SourceClip {
  id: string;
  name: string;
  frames: EncodedFrame[];
  /** Thumbnail of every `thumbEvery`-th frame. */
  thumbs: ImageBitmap[];
  thumbEvery: number;
  audio: ClipAudio | null;
  marks: Marks;
  /** Display color of the clip's lane and segments. */
  hue: number;
}

export interface ClipImport {
  id: string;
  name: string;
  progress: number;
}

/** Where an inserted picture sits in the frame: center in project pixels, scale relative to the project's fit/fill scale, clockwise rotation in degrees. */
export interface Placement {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

/** What shows behind an inserted picture: black, or the clean picture of the frame it replaces. */
export type Backdrop = "black" | "frame";

/** The picture an inserted keyframe is composed from, kept so it can be placed again. */
export interface KeyframeLayer {
  image: ImageBitmap;
  placement: Placement;
  /** 0–1, the picture's alpha over the backdrop. */
  opacity: number;
  backdrop: Backdrop;
  /** The replaced frame's clean picture, decoded the first time the "frame" backdrop is chosen. */
  backdropFrame?: ImageBitmap;
}

export interface KeyframeEdit {
  kind: "keyframe";
  frame: EncodedFrame;
  thumb: ImageBitmap;
  label: string;
  /** Present when the keyframe is a positionable picture (an image or another clip's frame). */
  layer?: KeyframeLayer;
}

export type Edit = { kind: "delete" } | { kind: "duplicate"; count: number } | KeyframeEdit;

/** A source range `[in, out)` placed on the output track; edits are keyed by source frame index. */
export interface Segment {
  id: string;
  clipId: string;
  in: number;
  out: number;
  edits: Readonly<Record<number, Edit>>;
}

export type View = { lane: "output" } | { lane: "clip"; clipId: string };
