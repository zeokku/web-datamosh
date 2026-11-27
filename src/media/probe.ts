import { ALL_FORMATS, BlobSource, Input } from "mediabunny";

export const MAX_SIZE = 4096;

/** H.264 in 4:2:0 needs even dimensions. */
export const even = (value: number) => Math.max(16, Math.round(value / 2) * 2);

/** A source size made encodable: even, and scaled down to fit `MAX_SIZE` with its aspect ratio kept. */
export function projectSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIZE / Math.max(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

/**
 * Measured rates drift (29.97002…), so a rate within 0.02% of a whole number or of an NTSC rate
 * (n·1000/1001) snaps to it exactly. The two are 0.1% apart, so they can't be confused.
 */
export function snapFrameRate(rate: number): number {
  const whole = Math.round(rate);
  const ntsc = Math.round(rate * 1.001) / 1.001;
  return [whole, ntsc].find((candidate) => Math.abs(rate - candidate) < candidate * 2e-4) ?? Math.round(rate * 1000) / 1000;
}

export const formatFps = (fps: number) => String(Number(fps.toFixed(3)));

export interface VideoFormat {
  width: number;
  height: number;
  /** Null when the track has no measurable rate (a single frame). */
  fps: number | null;
}

/** A video's display size (after rotation and pixel aspect ratio), made encodable, and its frame rate. */
export async function probeVideo(file: File): Promise<VideoFormat> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error(`${file.name} has no video track.`);
    // Packet durations count too, so a prefix of the stream measures the rate precisely.
    const { averagePacketRate } = await track.computePacketStats(300);
    const fps = Number.isFinite(averagePacketRate) && averagePacketRate > 0 ? snapFrameRate(averagePacketRate) : null;
    return { ...projectSize(await track.getDisplayWidth(), await track.getDisplayHeight()), fps };
  } finally {
    input.dispose();
  }
}
