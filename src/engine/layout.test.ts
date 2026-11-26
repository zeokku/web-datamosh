import { describe, expect, test } from "bun:test";
import type { FrameKind } from "../h264/frame.ts";
import type { Edit, EncodedFrame, Segment, SourceClip } from "../state/types.ts";
import { buildLayout } from "./layout.ts";

const frame = (kind: FrameKind): EncodedFrame => ({ data: new Uint8Array(), kind, ref: true });
const clip = (id: string, kinds: string): SourceClip => ({
  id,
  name: id,
  frames: [...kinds].map((k) => frame(k === "I" ? "idr" : "p")),
  thumbs: [],
  thumbEvery: 1,
  audio: null,
  marks: { in: null, out: null },
  hue: 0,
});
const segment = (clipId: string, start: number, end: number, edits: Record<number, Edit> = {}): Segment => ({ id: `${clipId}${start}`, clipId, in: start, out: end, edits });
const kinds = (segments: Segment[], clips: SourceClip[]) =>
  buildLayout(segments, clips)
    .frames.map((f) => (f.frame.kind === "idr" ? "I" : "P"))
    .join("");

const a = clip("a", "IPPPPIPPPP");
const b = clip("b", "IPPPP");

describe("buildLayout", () => {
  test("concatenates segments in order", () => {
    expect(kinds([segment("a", 0, 6), segment("b", 0, 3)], [a, b])).toBe("IPPPPIIPP");
  });

  test("delete removes the frame and records where it was", () => {
    const layout = buildLayout([segment("a", 0, 10, { 5: { kind: "delete" } })], [a]);
    expect(layout.frames).toHaveLength(9);
    expect(layout.deletions).toEqual([{ segmentId: "a0", source: 5, at: 5 }]);
  });

  test("duplicate repeats the frame and stretches its audio slice over the copies", () => {
    const layout = buildLayout([segment("a", 0, 4, { 2: { kind: "duplicate", count: 3 } })], [a]);
    expect(layout.frames.map((f) => `${f.source}.${f.copy}`)).toEqual(["0.0", "1.0", "2.0", "2.1", "2.2", "2.3", "3.0"]);
    expect(layout.audio).toEqual([
      { clipId: "a", srcStart: 0, srcEnd: 2, outStart: 0, outEnd: 2 },
      { clipId: "a", srcStart: 2, srcEnd: 3, outStart: 2, outEnd: 6 },
      { clipId: "a", srcStart: 3, srcEnd: 4, outStart: 6, outEnd: 7 },
    ]);
  });

  test("keyframe edits replace the frame", () => {
    const edit: Edit = { kind: "keyframe", frame: frame("idr"), thumb: {} as ImageBitmap, label: "x" };
    expect(kinds([segment("a", 0, 4, { 2: edit })], [a])).toBe("IPIP");
  });

  test("an output that starts on a P-frame is an error", () => {
    expect(buildLayout([segment("a", 1, 4)], [a]).error).not.toBeNull();
    expect(buildLayout([segment("a", 0, 4)], [a]).error).toBeNull();
  });

  test("audio pieces break where the source jumps", () => {
    const layout = buildLayout([segment("a", 0, 3), segment("a", 6, 8)], [a]);
    expect(layout.audio.map((p) => [p.srcStart, p.srcEnd])).toEqual([
      [0, 3],
      [6, 8],
    ]);
  });
});
