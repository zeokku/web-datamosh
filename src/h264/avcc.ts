import { parsePps, type Pps } from "./pps.ts";
import { parseSps, type Sps } from "./sps.ts";

/** Parameter sets from an AVCDecoderConfigurationRecord (`avcC`), keyed by id. */
export interface ParameterSets {
  sps: Map<number, Sps>;
  pps: Map<number, Pps>;
  lengthSize: number;
}

export function parseAvcc(record: Uint8Array): ParameterSets {
  let offset = 5;
  const readNals = (count: number): Uint8Array[] =>
    Array.from({ length: count }, () => {
      const length = (record[offset]! << 8) | record[offset + 1]!;
      const nal = record.subarray(offset + 2, offset + 2 + length);
      offset += 2 + length;
      return nal;
    });

  const spsNals = readNals(record[offset++]! & 0x1f);
  const ppsNals = readNals(record[offset++]!);
  return {
    sps: new Map(spsNals.map(parseSps).map((sps) => [sps.id, sps])),
    pps: new Map(ppsNals.map(parsePps).map((pps) => [pps.id, pps])),
    lengthSize: (record[4]! & 3) + 1,
  };
}

/** RFC 6381 codec string (`avc1.PPCCLL`) taken from the profile bytes of an `avcC` record. */
export function codecString(record: Uint8Array): string {
  const hex = (byte: number) => byte.toString(16).padStart(2, "0");
  return `avc1.${hex(record[1]!)}${hex(record[2]!)}${hex(record[3]!)}`;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
