import { computed } from "@preact/signals";
import type { FrameKind } from "../h264/frame.ts";
import { renumber } from "../h264/renumber.ts";
import { codec, layout } from "../state/store.ts";

/** A decodable sequence of AVCC access units. */
export interface Stream {
  frames: readonly Uint8Array[];
  kinds: readonly FrameKind[];
}

/** The output track as a valid H.264 stream, or null while it can't be decoded. */
export const outputStream = computed((): Stream | null => {
  const { frames, error } = layout.value;
  const setup = codec.value;
  if (!setup || error || frames.length === 0) return null;
  return {
    frames: renumber(frames.map((f) => f.frame.data), setup.params),
    kinds: frames.map((f) => f.frame.kind),
  };
});
