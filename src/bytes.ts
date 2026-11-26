/** A byte view of any WebCodecs buffer source, without copying. */
export const toBytes = (source: AllowSharedBufferSource): Uint8Array =>
  source instanceof ArrayBuffer || source instanceof SharedArrayBuffer ? new Uint8Array(source) : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
