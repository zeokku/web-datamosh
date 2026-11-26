import { writeBits } from "./bits.ts";
import type { ParameterSets } from "./avcc.ts";
import { fromRbsp, joinAvcc, splitAvcc, toRbsp } from "./nal.ts";
import { isSliceNal, parseSliceHeader } from "./slice.ts";

interface Numbering {
  frameNum: number;
  pocLsb: number;
}

/**
 * Rewrites `frame_num` and `pic_order_cnt_lsb` of every slice so the access units form one valid
 * sequence after frames were deleted, duplicated or spliced in. Deleting an IDR therefore makes the
 * following P-frames legally continue the previous sequence — the mosh — instead of a frame-number gap
 * that decoders would conceal differently. Both fields are fixed-width, so they are patched in place.
 * Assumes decode order equals display order (no B-frames), which normalization guarantees.
 */
export function renumber(frames: readonly Uint8Array[], params: ParameterSets): Uint8Array[] {
  let prevRefFrameNum = 0;
  let sinceIdr = 0;
  return frames.map((au) => {
    const nals = splitAvcc(au, params.lengthSize);
    const firstSlice = nals.find(isSliceNal);
    if (!firstSlice) return au;
    const header = parseSliceHeader(firstSlice, params);
    if (header.idr) {
      prevRefFrameNum = 0;
      sinceIdr = 0;
    }
    const maxFrameNum = 2 ** header.sps.log2MaxFrameNum;
    const target: Numbering = {
      frameNum: header.idr ? 0 : (prevRefFrameNum + 1) % maxFrameNum,
      pocLsb: (2 * sinceIdr) % 2 ** header.sps.log2MaxPocLsb,
    };
    if (header.ref) prevRefFrameNum = target.frameNum;
    sinceIdr++;

    const alreadyNumbered = header.frameNum === target.frameNum && (header.pocLsb ?? target.pocLsb) === target.pocLsb;
    return alreadyNumbered
      ? au
      : joinAvcc(
          nals.map((nal) => (isSliceNal(nal) ? patchSlice(nal, params, target) : nal)),
          params.lengthSize,
        );
  });
}

function patchSlice(nal: Uint8Array, params: ParameterSets, target: Numbering): Uint8Array {
  const rbsp = toRbsp(nal).slice();
  const header = parseSliceHeader(nal, params, rbsp);
  writeBits(rbsp, header.frameNumPos, header.sps.log2MaxFrameNum, target.frameNum);
  if (header.pocLsbPos !== null) writeBits(rbsp, header.pocLsbPos, header.sps.log2MaxPocLsb, target.pocLsb);
  return fromRbsp(rbsp);
}
