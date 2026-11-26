import { AudioSample, AudioSampleSource, BufferTarget, canEncodeAudio, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, QUALITY_HIGH } from "mediabunny";
import type { Stream } from "../engine/stream.ts";
import type { CodecSetup, ProjectSettings } from "../state/types.ts";
import { OUTPUT_SAMPLE_RATE, type Pcm } from "./audio.ts";

/**
 * Muxes the moshed stream into an MP4 without re-encoding, so the glitch lives in the bitstream itself
 * and plays the same in any player. Audio is encoded as AAC, or Opus where the browser lacks AAC.
 */
export async function exportMp4(stream: Stream, setup: CodecSetup, settings: ProjectSettings, audio: Pcm | null): Promise<Blob> {
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const video = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(video, { frameRate: settings.fps });
  const audioSource = audio ? new AudioSampleSource({ codec: await audioCodec(), quality: QUALITY_HIGH }) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();

  const duration = 1 / settings.fps;
  for (const [i, data] of stream.frames.entries()) {
    const packet = new EncodedPacket(data, stream.kinds[i] === "idr" ? "key" : "delta", i * duration, duration);
    await video.add(packet, i === 0 ? { decoderConfig: setup.decoderConfig } : undefined);
  }
  video.close();

  if (audio && audioSource) {
    for (let offset = 0; offset < audio[0].length; offset += OUTPUT_SAMPLE_RATE) {
      const [left, right] = audio.map((channel) => channel.subarray(offset, offset + OUTPUT_SAMPLE_RATE));
      const data = new Float32Array(left!.length * 2);
      data.set(left!);
      data.set(right!, left!.length);
      const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: OUTPUT_SAMPLE_RATE, timestamp: offset / OUTPUT_SAMPLE_RATE });
      await audioSource.add(sample);
      sample.close();
    }
    audioSource.close();
  }

  await output.finalize();
  return new Blob([output.target.buffer!], { type: "video/mp4" });
}

async function audioCodec(): Promise<"aac" | "opus"> {
  const options = { numberOfChannels: 2, sampleRate: OUTPUT_SAMPLE_RATE };
  if (await canEncodeAudio("aac", options)) return "aac";
  if (await canEncodeAudio("opus", options)) return "opus";
  throw new Error("This browser can't encode AAC or Opus audio.");
}
