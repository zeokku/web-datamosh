import { batch, computed, effect, type ReadonlySignal, untracked } from "@preact/signals";
import type { AudioPiece } from "../engine/layout.ts";
import { FrameView } from "../engine/player.ts";
import { outputStream, type Stream } from "../engine/stream.ts";
import { OUTPUT_SAMPLE_RATE, renderAudio } from "../media/audio.ts";
import { clipById, clips, codec, headOf, layout, notify, playing, setHead, settings, sourceClip, sourceClipId, view } from "../state/store.ts";
import type { View } from "../state/types.ts";

/** A preview canvas and the lane it shows. */
interface Pane {
  lane: ReadonlySignal<View | null>;
  stream: ReadonlySignal<Stream | null>;
  frameView: FrameView | null;
}

const OUTPUT: View = { lane: "output" };

const output: Pane = { lane: computed(() => OUTPUT), stream: outputStream, frameView: null };
const source: Pane = {
  lane: computed(() => {
    const clip = sourceClip.value;
    return clip ? { lane: "clip", clipId: clip.id } : null;
  }),
  stream: computed(() => {
    const clip = sourceClip.value;
    return clip ? { frames: clip.frames.map((f) => f.data), kinds: clip.frames.map((f) => f.kind) } : null;
  }),
  frameView: null,
};

const paneOf = (lane: View): Pane => (lane.lane === "output" ? output : source);

function audioPieces(lane: View): { pieces: readonly AudioPiece[]; frames: number } {
  if (lane.lane === "output") return { pieces: layout.value.audio, frames: layout.value.frames.length };
  const frames = clipById(lane.clipId)?.frames.length ?? 0;
  return { pieces: [{ clipId: lane.clipId, srcStart: 0, srcEnd: frames, outStart: 0, outEnd: frames }], frames };
}

let audioContext: AudioContext | null = null;
let audioNode: AudioBufferSourceNode | null = null;
let raf = 0;
/** Where the current playback started, for `stop` to return to. */
let playedFrom: { lane: View; frame: number } | null = null;

/** Connects the output and source preview canvases; returns a function that disconnects them. */
export function attachPreview(outputCanvas: HTMLCanvasElement, sourceCanvas: HTMLCanvasElement): () => void {
  const detach = [attachPane(output, outputCanvas), attachPane(source, sourceCanvas)];
  return () => {
    pause();
    detach.forEach((dispose) => dispose());
  };
}

function attachPane(pane: Pane, canvas: HTMLCanvasElement): () => void {
  const frameView = new FrameView(canvas, (message) => notify(message, true));
  pane.frameView = frameView;
  const showHead = () => {
    const lane = pane.lane.value;
    if (lane) frameView.show(headOf(lane));
  };
  const disposers = [
    effect(() => {
      const stream = pane.stream.value;
      const config = codec.value?.decoderConfig ?? null;
      untracked(() => {
        frameView.setStream(stream, config);
        showHead();
      });
    }),
    effect(() => {
      if (!playing.value) showHead();
    }),
  ];
  return () => {
    disposers.forEach((dispose) => dispose());
    frameView.dispose();
    pane.frameView = null;
  };
}

/** Selects `lane` for the transport; a clip lane also becomes the source pane's clip. */
export function selectLane(lane: View): void {
  if (playing.value) pause();
  view.value = lane;
  if (lane.lane === "clip") sourceClipId.value = lane.clipId;
}

/** Plays, or stops and returns to where playback started (Space in video editors). */
export function togglePlay(): void {
  if (playing.value) stop();
  else play();
}

/** Plays, or pauses where the playhead is. */
export function togglePause(): void {
  if (playing.value) pause();
  else play();
}

export function play(): void {
  const project = settings.value;
  const lane = view.value;
  const pane = paneOf(lane);
  if (!project || !pane.stream.value) return;
  const { pieces, frames } = audioPieces(lane);
  const startFrame = headOf(lane) >= frames - 1 ? 0 : headOf(lane);
  playedFrom = { lane, frame: startFrame };

  audioContext ??= new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
  void audioContext.resume();
  const [left, right] = renderAudio(pieces, clips.value, project.fps, frames);
  const buffer = audioContext.createBuffer(2, Math.max(1, left.length), OUTPUT_SAMPLE_RATE);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  audioNode = audioContext.createBufferSource();
  audioNode.buffer = buffer;
  audioNode.connect(audioContext.destination);
  const offset = startFrame / project.fps;
  const startedAt = audioContext.currentTime;
  audioNode.start(startedAt, offset);
  playing.value = true;

  // The audio clock drives the video, so both stay in sync even when decoding falls behind.
  const tick = () => {
    const frame = Math.floor((audioContext!.currentTime - startedAt + offset) * project.fps);
    if (frame >= frames) {
      setHead(lane, frames - 1);
      pause();
      return;
    }
    if (frame !== headOf(lane)) setHead(lane, frame);
    pane.frameView?.show(frame);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

/** Pauses and moves the playhead back to where playback started. */
export function stop(): void {
  const from = playedFrom;
  // One batch, so the preview decodes only the start frame, not the frame playback stopped at too.
  batch(() => {
    pause();
    if (from) setHead(from.lane, from.frame);
  });
}

export function pause(): void {
  cancelAnimationFrame(raf);
  audioNode?.stop();
  audioNode?.disconnect();
  audioNode = null;
  playing.value = false;
}

export function redrawPreview(): void {
  output.frameView?.redraw();
  source.frameView?.redraw();
}
