import { BitReader } from "./bits.ts";
import { toRbsp } from "./nal.ts";

export interface Pps {
  id: number;
  spsId: number;
  entropyCodingMode: boolean;
  bottomFieldPicOrderPresent: boolean;
}

export function parsePps(nal: Uint8Array): Pps {
  const r = new BitReader(toRbsp(nal));
  r.skip(8);
  const id = r.ue();
  const spsId = r.ue();
  const entropyCodingMode = r.bit() === 1;
  const bottomFieldPicOrderPresent = r.bit() === 1;
  return { id, spsId, entropyCodingMode, bottomFieldPicOrderPresent };
}
