import { keyframeBefore } from "../engine/layout.ts";
import type { CodecSetup, EncodedFrame } from "../state/types.ts";

/** Decodes frame `index` of a stream, starting from the keyframe before it. The caller closes the frame. */
export async function decodeFrame(setup: CodecSetup, frames: readonly EncodedFrame[], index: number): Promise<VideoFrame> {
  let result: VideoFrame | null = null;
  let failure: DOMException | null = null;
  const decoder = new VideoDecoder({
    output: (frame) => {
      if (frame.timestamp === index) {
        result?.close();
        result = frame;
      } else frame.close();
    },
    error: (error) => (failure = error),
  });
  decoder.configure(setup.decoderConfig);
  for (let i = keyframeBefore(frames.map((f) => f.kind), index); i <= index; i++) {
    const frame = frames[i]!;
    decoder.decode(new EncodedVideoChunk({ type: frame.kind === "idr" ? "key" : "delta", timestamp: i, data: frame.data }));
  }
  await decoder.flush().catch(() => undefined);
  decoder.close();
  if (failure) throw failure;
  if (!result) throw new Error(`Frame ${index} could not be decoded.`);
  return result;
}
