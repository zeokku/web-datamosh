export const NalType = {
  slice: 1,
  idr: 5,
  sei: 6,
  sps: 7,
  pps: 8,
  aud: 9,
} as const;

export const nalType = (nal: Uint8Array): number => nal[0]! & 0x1f;
export const nalRefIdc = (nal: Uint8Array): number => (nal[0]! >> 5) & 3;

/** Splits a length-prefixed (AVCC) access unit into NAL units. The returned arrays view `data`. */
export function splitAvcc(data: Uint8Array, lengthSize = 4): Uint8Array[] {
  const nals: Uint8Array[] = [];
  let offset = 0;
  while (offset + lengthSize <= data.length) {
    let length = 0;
    for (let i = 0; i < lengthSize; i++) length = length * 256 + data[offset + i]!;
    offset += lengthSize;
    if (offset + length > data.length) throw new RangeError("Truncated NAL unit");
    nals.push(data.subarray(offset, offset + length));
    offset += length;
  }
  return nals;
}

export function joinAvcc(nals: Uint8Array[], lengthSize = 4): Uint8Array {
  const out = new Uint8Array(nals.reduce((sum, nal) => sum + lengthSize + nal.length, 0));
  let offset = 0;
  for (const nal of nals) {
    for (let i = 0; i < lengthSize; i++) out[offset + i] = (nal.length >>> (8 * (lengthSize - 1 - i))) & 0xff;
    out.set(nal, offset + lengthSize);
    offset += lengthSize + nal.length;
  }
  return out;
}

/** Removes emulation-prevention bytes (00 00 03 → 00 00). */
export function toRbsp(nal: Uint8Array): Uint8Array {
  const out = new Uint8Array(nal.length);
  let length = 0;
  let zeros = 0;
  for (const byte of nal) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    out[length++] = byte;
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return out.subarray(0, length);
}

/** Inserts emulation-prevention bytes so no 00 00 0x (x ≤ 3) sequence appears. */
export function fromRbsp(rbsp: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const byte of rbsp) {
    if (zeros >= 2 && byte <= 3) {
      out.push(3);
      zeros = 0;
    }
    out.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(out);
}
