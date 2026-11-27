import { computed, signal } from "@preact/signals";
import { buildLayout } from "../engine/layout.ts";
import { clips, output } from "../state/store.ts";

export const LABEL_WIDTH = 150;
/** Space after the last frame, so the output's end-of-track drop marker and trim edge stay reachable. */
export const END_PADDING = 24;
/** Wide enough for each frame to show its whole thumbnail; zooming further reveals nothing. */
const MAX_ZOOM = 96;

/** Horizontal scroll of the timeline, in CSS pixels. */
export const scrollX = signal(0);
/** Width of the lane canvases (timeline width minus the label column). */
export const trackWidth = signal(800);
/** The scale the user zoomed to, in px per frame; null while the timeline is fitted to its content. */
const zoom = signal<number | null>(null);

/**
 * Longest lane in frames. The output length is the committed one, not the draft, so trimming the
 * longest segment doesn't rescale the timeline under the cursor.
 */
const timelineLength = computed(() =>
  Math.max(1, buildLayout(output.value, clips.value).frames.length, ...clips.value.map((clip) => clip.frames.length)),
);

export const fitZoom = computed(() => Math.max(1, trackWidth.value - END_PADDING) / timelineLength.value);
export const maxZoom = computed(() => Math.max(MAX_ZOOM, fitZoom.value));
export const pxPerFrame = computed(() => Math.min(maxZoom.value, Math.max(fitZoom.value, zoom.value ?? fitZoom.value)));
/** Scrollable width of the lane area. */
export const contentWidth = computed(() => Math.max(trackWidth.value, timelineLength.value * pxPerFrame.value + END_PADDING));

/** Zooms to `next` px per frame, keeping the frame under `anchorX` in place; at or below fit, the timeline becomes fitted. */
export function setZoom(next: number, anchorX = trackWidth.value / 2): void {
  const fit = fitZoom.value;
  if (next <= fit * 1.001) {
    zoom.value = null;
    scrollX.value = 0;
    return;
  }
  const frame = (scrollX.value + anchorX) / pxPerFrame.value;
  zoom.value = Math.min(maxZoom.value, next);
  scrollX.value = Math.min(contentWidth.value - trackWidth.value, Math.max(0, frame * pxPerFrame.value - anchorX));
}
