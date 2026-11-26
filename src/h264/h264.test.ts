import { describe, expect, test } from "bun:test";
import { ffmpegDecode, loadFixture, toAnnexB } from "../../test/helpers.ts";
import { BitReader, writeBits } from "./bits.ts";
import { bytesEqual, codecString, parseAvcc } from "./avcc.ts";
import { describeFrame } from "./frame.ts";
import { fromRbsp, toRbsp } from "./nal.ts";
import { renumber } from "./renumber.ts";

const a = await loadFixture("a");
const b = await loadFixture("b");
const params = parseAvcc(a.avcc);
const kinds = (frames: Uint8Array[]) => frames.map((f) => describeFrame(f, params).kind).join("");

describe("bits", () => {
  test("reads Exp-Golomb codes", () => {
    // 1 | 010 | 011 | 00100 → ue 0, 1, 2, 3
    const r = new BitReader(Uint8Array.of(0b10100110, 0b01000000));
    expect([r.ue(), r.ue(), r.ue(), r.ue()]).toEqual([0, 1, 2, 3]);
  });

  test("writeBits overwrites across byte boundaries", () => {
    const data = new Uint8Array(2);
    writeBits(data, 5, 6, 0b101101);
    expect(new BitReader(data).u(16)).toBe(0b0000010110100000);
  });

  test("emulation prevention round-trips", () => {
    const rbsp = Uint8Array.of(0, 0, 1, 0, 0, 0, 5, 0, 0, 3);
    const escaped = fromRbsp(rbsp);
    expect([...escaped]).toEqual([0, 0, 3, 1, 0, 0, 3, 0, 5, 0, 0, 3, 3]);
    expect([...toRbsp(escaped)]).toEqual([...rbsp]);
  });
});

describe("parameter sets", () => {
  test("parses the fixture avcC", () => {
    const sps = params.sps.get(0)!;
    expect(sps).toMatchObject({ width: 64, height: 64, pocType: 2, frameMbsOnly: true });
    expect(codecString(a.avcc)).toStartWith("avc1.42");
  });

  test("clips encoded with one config share their headers", () => {
    expect(bytesEqual(a.avcc, b.avcc)).toBeTrue();
  });
});

describe("frames", () => {
  test("classifies keyframes every 10 frames", () => {
    expect(kinds(a.frames)).toBe(`idr${"p".repeat(9)}`.repeat(3));
  });

  test("the untouched stream already has valid numbering", () => {
    const out = renumber(a.frames, params);
    expect(out.every((frame, i) => frame === a.frames[i])).toBeTrue();
  });
});

describe("mosh edits decode cleanly after renumbering", () => {
  const decode = (frames: Uint8Array[]) => ffmpegDecode(toAnnexB(a.avcc, renumber(frames, params)));

  test("without renumbering, a deleted keyframe makes ffmpeg drop frames", async () => {
    const { frames } = await ffmpegDecode(toAnnexB(a.avcc, a.frames.toSpliced(10, 1)));
    expect(frames).toBeLessThan(29);
  });

  test("delete keyframe", async () => {
    const { log, frames } = await decode(a.frames.toSpliced(10, 1));
    expect(log).toBe("");
    expect(frames).toBe(29);
  });

  test("duplicate P-frame ×20 (bloom)", async () => {
    const bloom = a.frames.toSpliced(5, 0, ...Array<Uint8Array>(20).fill(a.frames[5]!));
    const { log, frames } = await decode(bloom);
    expect(log).toBe("");
    expect(frames).toBe(50);
  });

  test("splice clip B after A with B's keyframe removed", async () => {
    const { log, frames } = await decode([...a.frames.slice(0, 15), ...b.frames.slice(1, 20)]);
    expect(log).toBe("");
    expect(frames).toBe(34);
  });

  test("replace A's keyframe with B's", async () => {
    const { log, frames } = await decode(a.frames.with(10, b.frames[0]!));
    expect(log).toBe("");
    expect(frames).toBe(30);
  });
});

describe("POC type 0 streams", () => {
  class BitWriter {
    bits: number[] = [];
    u(n: number, v: number) {
      for (let i = n - 1; i >= 0; i--) this.bits.push((v >> i) & 1);
      return this;
    }
    ue(v: number) {
      const len = Math.floor(Math.log2(v + 1));
      return this.u(len, 0).u(len + 1, v + 1);
    }
    nal(header: number) {
      const bits = [...this.bits, 1];
      while (bits.length % 8) bits.push(0);
      const bytes = Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((b, bit) => b * 2 + bit, 0));
      return fromRbsp(Uint8Array.of(header, ...bytes));
    }
  }
  const lengthPrefixed = (nal: Uint8Array) => Uint8Array.of(0, 0, 0, nal.length, ...nal);
  // SPS: baseline, log2_max_frame_num 4, POC type 0 with 6-bit lsb, 64×64.
  const sps = new BitWriter().u(8, 66).u(8, 0).u(8, 30).ue(0).ue(0).ue(0).ue(2).ue(1).u(1, 0).ue(3).ue(3).u(1, 1).u(1, 1).u(1, 0).u(1, 0).nal(0x67);
  const pps = new BitWriter().ue(0).ue(0).u(1, 0).u(1, 0).nal(0x68);
  const record = Uint8Array.of(1, 66, 0, 30, 0xff, 0xe1, 0, sps.length, ...sps, 1, 0, pps.length, ...pps);
  const poc0 = parseAvcc(record);
  const slice = (idr: boolean, frameNum: number, poc: number) => {
    const w = new BitWriter().ue(0).ue(idr ? 7 : 5).ue(0).u(4, frameNum);
    if (idr) w.ue(0);
    return lengthPrefixed(w.u(6, poc).u(8, 0xa5).nal(idr ? 0x65 : 0x61));
  };
  const read = (au: Uint8Array) => {
    const r = new BitReader(toRbsp(au.subarray(4)));
    r.skip(8);
    r.ue();
    r.ue();
    r.ue();
    const frameNum = r.u(4);
    if ((au[4]! & 0x1f) === 5) r.ue();
    return [frameNum, r.u(6), r.u(8)];
  };

  test("renumbering rewrites frame_num and pic_order_cnt_lsb, keeping the slice data", () => {
    // Keyframe at index 2 deleted: frames 3, 4 had numbering 1, 2 in their own sequence.
    const stream = [slice(true, 0, 0), slice(false, 1, 2), slice(false, 1, 2), slice(false, 2, 4)];
    expect(renumber(stream, poc0).map(read)).toEqual([
      [0, 0, 0xa5],
      [1, 2, 0xa5],
      [2, 4, 0xa5],
      [3, 6, 0xa5],
    ]);
  });

  test("frame_num and POC wrap at their maximum", () => {
    const stream = [slice(true, 0, 0), ...Array.from({ length: 40 }, () => slice(false, 1, 2))];
    const last = read(renumber(stream, poc0).at(-1)!);
    expect(last).toEqual([40 % 16, (2 * 40) % 64, 0xa5]);
  });
});
