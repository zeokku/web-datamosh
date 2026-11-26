import { signal } from "@preact/signals";

/** The open frame context menu: viewport position and output frame index. */
export const menu = signal<{ x: number; y: number; index: number } | null>(null);
