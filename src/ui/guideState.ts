import { signal } from "@preact/signals";

const SEEN_KEY = "datamosh.guideSeen";

export const guideOpen = signal(false);

export function openGuide(): void {
  guideOpen.value = true;
}

/** Marked seen on close, not on open, so a reload before it's read shows it again. */
export function closeGuide(): void {
  guideOpen.value = false;
  localStorage.setItem(SEEN_KEY, "1");
}

/** Opens the guide unless this browser has already closed it once. */
export function showGuideOnce(): void {
  if (!localStorage.getItem(SEEN_KEY)) openGuide();
}
