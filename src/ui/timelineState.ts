import { signal } from "@preact/signals";

export const LABEL_WIDTH = 150;
/** Horizontal scroll of the timeline, in CSS pixels. */
export const scrollX = signal(0);
/** Width of the lane canvases (timeline width minus the label column). */
export const trackWidth = signal(800);
