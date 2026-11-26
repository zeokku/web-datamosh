import type { ParameterSets } from "./avcc.ts";
import { splitAvcc } from "./nal.ts";
import { isSliceNal, parseSliceHeader } from "./slice.ts";

/** `idr` is an instantaneous refresh; `i` an intra frame that still lets later frames reference earlier ones. */
export type FrameKind = "idr" | "i" | "p" | "b";

export interface FrameInfo {
  kind: FrameKind;
  ref: boolean;
}

/** Classifies an AVCC access unit by its slice headers. */
export function describeFrame(au: Uint8Array, params: ParameterSets): FrameInfo {
  const headers = splitAvcc(au, params.lengthSize)
    .filter(isSliceNal)
    .map((nal) => parseSliceHeader(nal, params));
  const first = headers[0];
  if (!first) throw new Error("Access unit contains no slices");
  const types = new Set(headers.map((h) => h.type));
  const kind = first.idr ? "idr" : types.has("B") ? "b" : types.has("P") || types.has("SP") ? "p" : "i";
  return { kind, ref: first.ref };
}
