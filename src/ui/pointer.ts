import type { TargetedPointerEvent } from "preact";

/** Routes pointer moves and release to callbacks while the button is held, even outside the element. */
export function trackPointer(e: TargetedPointerEvent<HTMLElement>, onMove: (e: PointerEvent) => void, onUp: (e: PointerEvent) => void): void {
  const element = e.currentTarget;
  element.setPointerCapture(e.pointerId);
  const move = (event: PointerEvent) => onMove(event);
  const up = (event: PointerEvent) => {
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
    onUp(event);
  };
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
}
