import { AudioSampleSink, type InputAudioTrack } from "mediabunny";
import { continues, type AudioPiece } from "../engine/layout.ts";
import type { ClipAudio, SourceClip } from "../state/types.ts";

export const OUTPUT_SAMPLE_RATE = 48000;

/** Stereo output PCM. */
export type Pcm = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
/** Fade length at audio cuts, so jumps between source ranges don't click. */
const FADE_SAMPLES = 96;

/** Decodes a clip's audio to stereo PCM aligned with its first video frame at `videoStart`. */
export async function readClipAudio(track: InputAudioTrack, videoStart: number, duration: number): Promise<ClipAudio> {
  const sampleRate = await track.getSampleRate();
  const length = Math.ceil(duration * sampleRate);
  const channels: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  for await (const sample of new AudioSampleSink(track).samples(videoStart, videoStart + duration)) {
    const offset = Math.round((sample.timestamp - videoStart) * sampleRate);
    const planes = channels.map((_, c) => {
      const plane = new Float32Array(sample.numberOfFrames);
      sample.copyTo(plane, { planeIndex: Math.min(c, sample.numberOfChannels - 1), format: "f32-planar" });
      return plane;
    });
    sample.close();
    planes.forEach((plane, c) => {
      // Samples may start before the first video frame or run past the clip end.
      const from = Math.max(0, -offset);
      const to = Math.min(plane.length, length - offset);
      if (to > from) channels[c]!.set(plane.subarray(from, to), offset + from);
    });
  }
  return { sampleRate, channels };
}

const ramp = (distance: number, fade: number): number => (fade ? Math.min(1, distance / fade) : 1);

/**
 * Renders the output audio: each piece is resampled from its source range to its output length, so
 * bloomed frames stretch (and pitch down) their audio and deleted frames drop theirs.
 */
export function renderAudio(pieces: readonly AudioPiece[], clips: readonly SourceClip[], fps: number, totalFrames: number): Pcm {
  const length = Math.ceil((totalFrames / fps) * OUTPUT_SAMPLE_RATE);
  const out: Pcm = [new Float32Array(length), new Float32Array(length)];
  pieces.forEach((piece, i) => {
    const audio = clips.find((clip) => clip.id === piece.clipId)?.audio;
    if (!audio) return;
    const outStart = Math.round((piece.outStart / fps) * OUTPUT_SAMPLE_RATE);
    const outEnd = Math.min(length, Math.round((piece.outEnd / fps) * OUTPUT_SAMPLE_RATE));
    const srcStart = (piece.srcStart / fps) * audio.sampleRate;
    const step = (((piece.srcEnd - piece.srcStart) / fps) * audio.sampleRate) / (outEnd - outStart);
    const prev = pieces[i - 1];
    const next = pieces[i + 1];
    const fadeIn = prev && continues(prev, piece) ? 0 : FADE_SAMPLES;
    const fadeOut = next && continues(piece, next) ? 0 : FADE_SAMPLES;
    for (let c = 0; c < 2; c++) {
      const src = audio.channels[c]!;
      const dst = out[c]!;
      for (let j = outStart; j < outEnd; j++) {
        const pos = srcStart + (j - outStart) * step;
        const k = Math.floor(pos);
        const a = src[k] ?? 0;
        const sample = a + ((src[k + 1] ?? a) - a) * (pos - k);
        dst[j] = sample * Math.min(ramp(j - outStart, fadeIn), ramp(outEnd - j, fadeOut));
      }
    }
  });
  return out;
}
