import { $ } from "bun";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import { toBytes } from "../src/bytes.ts";
import { splitAvcc } from "../src/h264/nal.ts";

export interface Fixture {
  avcc: Uint8Array;
  frames: Uint8Array[];
}

export async function loadFixture(name: string): Promise<Fixture> {
  const bytes = await Bun.file(new URL(`./fixtures/${name}.mp4`, import.meta.url)).arrayBuffer();
  const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) });
  const track = await input.getPrimaryVideoTrack();
  const description = (await track?.getDecoderConfig())?.description;
  if (!track || !description) throw new Error(`${name} has no H.264 track`);
  const frames: Uint8Array[] = [];
  for await (const packet of new EncodedPacketSink(track).packets()) frames.push(packet.data);
  return { avcc: toBytes(description), frames };
}

const START_CODE = [0, 0, 0, 1];

/** Annex B stream (SPS/PPS first), which ffmpeg reads as raw `.h264`. */
export function toAnnexB(avcc: Uint8Array, frames: readonly Uint8Array[]): Uint8Array {
  const parts: number[] = [];
  let offset = 5;
  for (const count of [avcc[offset++]! & 0x1f, -1]) {
    const n = count === -1 ? avcc[offset++]! : count;
    for (let i = 0; i < n; i++) {
      const length = (avcc[offset]! << 8) | avcc[offset + 1]!;
      parts.push(...START_CODE, ...avcc.subarray(offset + 2, offset + 2 + length));
      offset += 2 + length;
    }
  }
  for (const au of frames) for (const nal of splitAvcc(au)) parts.push(...START_CODE, ...nal);
  return Uint8Array.from(parts);
}

/** Decodes a raw H.264 stream with ffmpeg; returns its warnings/errors and the decoded frame count. */
export async function ffmpegDecode(stream: Uint8Array): Promise<{ log: string; frames: number }> {
  const path = `${import.meta.dir}/../node_modules/.cache/decode-${crypto.randomUUID()}.h264`;
  await Bun.write(path, stream);
  const result = await $`ffmpeg -hide_banner -v warning -i ${path} -f framemd5 -`.quiet().nothrow();
  await $`rm -f ${path}`;
  const frames = result.stdout.toString().split("\n").filter((line) => /^\d/.test(line)).length;
  return { log: result.stderr.toString().trim(), frames };
}
