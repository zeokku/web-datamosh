import { toBytes } from "../bytes.ts";
import { bytesEqual, codecString, parseAvcc } from "../h264/avcc.ts";
import { describeFrame } from "../h264/frame.ts";
import type { CodecSetup, EncodedFrame, ProjectSettings } from "../state/types.ts";
import { projectCanvas } from "./draw.ts";

/** [level_idc, max frame size in macroblocks, max macroblocks per second] from H.264 Table A-1. */
const LEVELS: readonly [number, number, number][] = [
  [0x1e, 1620, 40500],
  [0x1f, 3600, 108000],
  [0x20, 5120, 216000],
  [0x28, 8192, 245760],
  [0x2a, 8704, 522240],
  [0x32, 22080, 589824],
  [0x33, 36864, 983040],
  [0x34, 36864, 2073600],
];

function levelFor({ width, height, fps }: ProjectSettings): number {
  const frameMbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level = LEVELS.find(([, maxFs, maxMbps]) => frameMbs <= maxFs && frameMbs * fps <= maxMbps);
  return (level ?? LEVELS.at(-1)!)[0];
}

/**
 * Software encoding first: it gives the same headers on every machine and, unlike some hardware
 * encoders, never emits B-frames, which renumbering doesn't support.
 */
async function chooseEncoderConfig(settings: ProjectSettings): Promise<VideoEncoderConfig> {
  const level = levelFor(settings).toString(16).padStart(2, "0");
  const bitrate = Math.round(Math.min(40e6, settings.width * settings.height * settings.fps * 0.12));
  for (const hardwareAcceleration of ["prefer-software", "no-preference"] as const) {
    for (const profile of ["6400", "4d00", "42e0"]) {
      const config: VideoEncoderConfig = {
        codec: `avc1.${profile}${level}`,
        width: settings.width,
        height: settings.height,
        framerate: settings.fps,
        bitrate,
        latencyMode: "quality",
        hardwareAcceleration,
        avc: { format: "avc" },
      };
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    }
  }
  throw new Error(`This browser can't encode H.264 at ${settings.width}×${settings.height}.`);
}

interface EncodeResult {
  frames: EncodedVideoChunk[];
  avcc: Uint8Array;
}

/** Encodes frames with a fresh encoder; `keyFrame(i)` decides which ones are forced to be IDR. */
export async function encodeFrames(config: VideoEncoderConfig, frames: AsyncIterable<VideoFrame> | Iterable<VideoFrame>, keyFrame: (index: number) => boolean): Promise<EncodeResult> {
  const chunks: EncodedVideoChunk[] = [];
  let avcc: Uint8Array | null = null;
  let failure: DOMException | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      chunks.push(chunk);
      const description = meta?.decoderConfig?.description;
      if (description) avcc = toBytes(description).slice();
    },
    error: (error) => (failure = error),
  });
  encoder.configure(config);
  let index = 0;
  for await (const frame of frames) {
    if (failure) break;
    encoder.encode(frame, { keyFrame: keyFrame(index++) });
    frame.close();
    while (encoder.encodeQueueSize > 4) await new Promise((resolve) => encoder.addEventListener("dequeue", resolve, { once: true }));
  }
  if (!failure) await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  if (!avcc) throw new Error("The encoder produced no decoder configuration.");
  return { frames: chunks, avcc };
}

export function toEncodedFrame(chunk: EncodedVideoChunk, setup: Pick<CodecSetup, "params">): EncodedFrame {
  const data = new Uint8Array(chunk.byteLength);
  chunk.copyTo(data);
  const info = describeFrame(data, setup.params);
  if (info.kind === "b") throw new Error("The browser's encoder produced B-frames, which can't be moshed reliably.");
  return { data, ...info };
}

/** Picks the encoder for a new project and records the stream headers it produces. */
export async function createCodecSetup(settings: ProjectSettings): Promise<CodecSetup> {
  const encoderConfig = await chooseEncoderConfig(settings);
  const { canvas } = projectCanvas(settings);
  const { avcc } = await encodeFrames(encoderConfig, [new VideoFrame(canvas, { timestamp: 0 })], () => true);
  return {
    encoderConfig,
    avcc,
    params: parseAvcc(avcc),
    decoderConfig: { codec: codecString(avcc), codedWidth: settings.width, codedHeight: settings.height, description: avcc, optimizeForLatency: true },
  };
}

export function assertSameHeaders(setup: CodecSetup, avcc: Uint8Array): void {
  if (!bytesEqual(setup.avcc, avcc)) {
    throw new Error("The encoder changed its stream headers, so this frame can't be mixed with the project's clips.");
  }
}

/** Encodes one picture as an IDR keyframe that can replace any frame of the project. */
export async function encodeKeyframe(setup: CodecSetup, frame: VideoFrame): Promise<EncodedFrame> {
  const { frames, avcc } = await encodeFrames(setup.encoderConfig, [frame], () => true);
  assertSameHeaders(setup, avcc);
  const encoded = toEncodedFrame(frames[0]!, setup);
  if (encoded.kind !== "idr") throw new Error("The encoder didn't produce a keyframe.");
  return encoded;
}
