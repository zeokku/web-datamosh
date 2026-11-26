/** Reads an H.264 RBSP (emulation-prevention bytes already removed) bit by bit. */
export class BitReader {
  pos = 0;

  constructor(private readonly data: Uint8Array) {}

  bit(): number {
    const byte = this.data[this.pos >> 3];
    if (byte === undefined) throw new RangeError("Read past end of RBSP");
    const value = (byte >> (7 - (this.pos & 7))) & 1;
    this.pos++;
    return value;
  }

  u(bits: number): number {
    let value = 0;
    for (let i = 0; i < bits; i++) value = value * 2 + this.bit();
    return value;
  }

  ue(): number {
    let zeros = 0;
    while (this.bit() === 0) {
      zeros++;
      if (zeros > 31) throw new RangeError("Invalid Exp-Golomb code");
    }
    return 2 ** zeros - 1 + this.u(zeros);
  }

  se(): number {
    const k = this.ue();
    return k % 2 === 1 ? (k + 1) / 2 : -(k / 2);
  }

  skip(bits: number): void {
    this.pos += bits;
  }
}

/** Overwrites `bits` bits at bit offset `pos` with `value`, in place. */
export function writeBits(data: Uint8Array, pos: number, bits: number, value: number): void {
  for (let i = 0; i < bits; i++) {
    const bit = Math.floor(value / 2 ** (bits - 1 - i)) & 1;
    const p = pos + i;
    const mask = 1 << (7 - (p & 7));
    const index = p >> 3;
    data[index] = bit ? data[index]! | mask : data[index]! & ~mask;
  }
}
