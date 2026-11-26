import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, type InputVideoTrack, VideoSampleSink } from "mediabunny";
import type { CodecSetup, ProjectSettings, SourceClip } from "../state/types.ts";
import { readClipAudio } from "./audio.ts";
import { fitMode, projectCanvas, thumbnail } from "./draw.ts";
import { assertSameHeaders, encodeFrames, toEncodedFrame } from "./encoder.ts";

/** Thumbnails kept per clip at most; longer clips keep every n-th frame's. */
const MAX_THUMBS = 3000;

export type ImportedClip = Pick<SourceClip, "frames" | "thumbs" | "thumbEvery" | "audio">;

/**
 * Re-encodes any video the browser can decode into the project's shared H.264 format: project size
 * and frame rate, with an IDR on the first frame and, in "source" mode, wherever the source had a
 * keyframe. Afterwards every frame of every clip can be spliced with every other. The encoder may
 * still add IDRs at scene cuts on its own; frame types are read back from its output.
 */
export async function importClip(file: File, settings: ProjectSettings, setup: CodecSetup, onProgress: (fraction: number) => void): Promise<ImportedClip> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error(`${file.name} has no video track.`);
    if (!(await track.canDecode())) throw new Error(`This browser can't decode the ${(await track.getCodec()) ?? "unknown"} video in ${file.name}.`);

    const start = await track.getFirstTimestamp();
    const end = await track.computeDuration();
    const count = Math.max(1, Math.floor((end - start) * settings.fps));
    const thumbEvery = Math.ceil(count / MAX_THUMBS);
    const thumbs: ImageBitmap[] = [];
    const keys: boolean[] = [];

    const frames = renderFrames(track, settings, start, count, keys, async (canvas, index) => {
      if (index % thumbEvery === 0) thumbs.push(await thumbnail(canvas, settings));
      onProgress(index / count);
    });
    const keyFrame = settings.keyframes === "source" ? (index: number) => keys[index] ?? false : (index: number) => index === 0;
    const encoded = await encodeFrames(setup.encoderConfig, frames, keyFrame);
    assertSameHeaders(setup, encoded.avcc);

    const audioTrack = await input.getPrimaryAudioTrack();
    const audio = audioTrack && (await audioTrack.canDecode()) ? await readClipAudio(audioTrack, start, count / settings.fps) : null;
    return { frames: encoded.frames.map((chunk) => toEncodedFrame(chunk, setup)), thumbs, thumbEvery, audio };
  } finally {
    input.dispose();
  }
}

/** Source frames resampled to the project frame rate; `keys[i]` is set when frame i starts a source GOP. */
async function* renderFrames(
  track: InputVideoTrack,
  settings: ProjectSettings,
  start: number,
  count: number,
  keys: boolean[],
  onFrame: (canvas: OffscreenCanvas, index: number) => Promise<void>,
): AsyncGenerator<VideoFrame> {
  const keyTimes = new Set<number>();
  for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
    if (packet.type === "key") keyTimes.add(packet.timestamp);
  }

  const { canvas, ctx } = projectCanvas(settings);
  const timestamps = Array.from({ length: count }, (_, i) => start + i / settings.fps);
  const frameDuration = Math.round(1e6 / settings.fps);
  let previous: number | null = null;
  let index = 0;
  for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(timestamps)) {
    // Without a new sample (gaps, repeated timestamps) the previous picture is encoded again.
    if (sample) {
      ctx.fillRect(0, 0, settings.width, settings.height);
      sample.drawWithFit(ctx, { fit: fitMode(settings) });
      keys[index] = index === 0 || (keyTimes.has(sample.timestamp) && sample.timestamp !== previous);
      previous = sample.timestamp;
      sample.close();
    } else keys[index] = index === 0;
    await onFrame(canvas, index);
    yield new VideoFrame(canvas, { timestamp: index * frameDuration, duration: frameDuration });
    index++;
  }
}
