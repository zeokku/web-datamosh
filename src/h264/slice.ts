import { BitReader } from "./bits.ts";
import type { ParameterSets } from "./avcc.ts";
import { NalType, nalRefIdc, nalType, toRbsp } from "./nal.ts";
import type { Sps } from "./sps.ts";

export type SliceType = "P" | "B" | "I" | "SP" | "SI";
const SLICE_TYPES: readonly SliceType[] = ["P", "B", "I", "SP", "SI"];

export interface SliceHeader {
  type: SliceType;
  idr: boolean;
  ref: boolean;
  sps: Sps;
  frameNum: number;
  /** Bit offset of `frame_num` in the RBSP. */
  frameNumPos: number;
  pocLsb: number | null;
  /** Bit offset of `pic_order_cnt_lsb` in the RBSP, when the SPS uses POC type 0. */
  pocLsbPos: number | null;
}

export const isSliceNal = (nal: Uint8Array): boolean => {
  const type = nalType(nal);
  return type === NalType.slice || type === NalType.idr;
};

/** Parses a slice header up to `pic_order_cnt_lsb` — the fields that renumbering rewrites. */
export function parseSliceHeader(nal: Uint8Array, params: ParameterSets, rbsp = toRbsp(nal)): SliceHeader {
  const r = new BitReader(rbsp);
  r.skip(8);
  r.ue(); // first_mb_in_slice
  const type = SLICE_TYPES[r.ue() % 5]!;
  const pps = params.pps.get(r.ue());
  if (!pps) throw new Error("Slice references an unknown PPS");
  const sps = params.sps.get(pps.spsId);
  if (!sps) throw new Error("PPS references an unknown SPS");
  if (sps.separateColourPlane) r.skip(2);

  const frameNumPos = r.pos;
  const frameNum = r.u(sps.log2MaxFrameNum);
  if (!sps.frameMbsOnly && r.bit()) throw new Error("Interlaced (field) streams are not supported");
  const idr = nalType(nal) === NalType.idr;
  if (idr) r.ue(); // idr_pic_id

  let pocLsb: number | null = null;
  let pocLsbPos: number | null = null;
  if (sps.pocType === 0) {
    pocLsbPos = r.pos;
    pocLsb = r.u(sps.log2MaxPocLsb);
  }
  return { type, idr, ref: nalRefIdc(nal) !== 0, sps, frameNum, frameNumPos, pocLsb, pocLsbPos };
}
