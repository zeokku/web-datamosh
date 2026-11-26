import { computed, effect, untracked } from "@preact/signals";
import type { AudioPiece } from "../engine/layout.ts";
import { FrameView } from "../engine/player.ts";
import { outputStream, type Stream } from "../engine/stream.ts";
import { OUTPUT_SAMPLE_RATE, renderAudio } from "../media/audio.ts";
import { clipById, clips, codec, headOf, layout, notify, playhead, playing, setHead, settings, view } from "../state/store.ts";
import type { View } from "../state/types.ts";

/** The stream of the lane shown in the preview: the moshed output or a clean source clip. */
const currentStream = computed((): Stream | null => {
  const lane = view.value;
  if (lane.lane === "output") return outputStream.value;
  const clip = clipById(lane.clipId);
  return clip ? { frames: clip.frames.map((f) => f.data), kinds: clip.frames.map((f) => f.kind) } : null;
});

function audioPieces(lane: View): { pieces: readonly AudioPiece[]; frames: number } {
  if (lane.lane === "output") return { pieces: layout.value.audio, frames: layout.value.frames.length };
  const frames = clipById(lane.clipId)?.frames.length ?? 0;
  return { pieces: [{ clipId: lane.clipId, srcStart: 0, srcEnd: frames, outStart: 0, outEnd: frames }], frames };
}

let frameView: FrameView | null = null;
let audioContext: AudioContext | null = null;
let audioNode: AudioBufferSourceNode | null = null;
let raf = 0;

/** Connects the preview canvas; returns a function that disconnects it. */
export function attachPreview(canvas: HTMLCanvasElement): () => void {
  frameView = new FrameView(canvas, (message) => notify(message, true));
  const disposers = [
    effect(() => {
      const stream = currentStream.value;
      const config = codec.value?.decoderConfig ?? null;
      untracked(() => {
        frameView?.setStream(stream, config);
        frameView?.show(playhead.value);
      });
    }),
    effect(() => {
      if (!playing.value) frameView?.show(playhead.value);
    }),
  ];
  return () => {
    pause();
    disposers.forEach((dispose) => dispose());
    frameView?.dispose();
    frameView = null;
  };
}

/** Shows `lane` in the preview. */
export function selectLane(lane: View): void {
  if (playing.value) pause();
  view.value = lane;
}

export function togglePlay(): void {
  if (playing.value) pause();
  else play();
}

export function play(): void {
  const project = settings.value;
  if (!project || !currentStream.value) return;
  const lane = view.value;
  const { pieces, frames } = audioPieces(lane);
  const startFrame = headOf(lane) >= frames - 1 ? 0 : headOf(lane);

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
    frameView?.show(frame);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

export function pause(): void {
  cancelAnimationFrame(raf);
  audioNode?.stop();
  audioNode?.disconnect();
  audioNode = null;
  playing.value = false;
}

export function redrawPreview(): void {
  frameView?.redraw();
}
