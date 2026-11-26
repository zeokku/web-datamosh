import { signal } from "@preact/signals";
import { output } from "./store.ts";
import type { Segment } from "./types.ts";

type Snapshot = readonly Segment[];

const past = signal<readonly Snapshot[]>([]);
const future = signal<readonly Snapshot[]>([]);

export const canUndo = () => past.value.length > 0;
export const canRedo = () => future.value.length > 0;

/** Replaces the output track, recording the previous state for undo. */
export function commit(next: Snapshot): void {
  if (next === output.value) return;
  past.value = [...past.value, output.value];
  future.value = [];
  output.value = next;
}

export function undo(): void {
  const previous = past.value.at(-1);
  if (!previous) return;
  past.value = past.value.slice(0, -1);
  future.value = [output.value, ...future.value];
  output.value = previous;
}

export function redo(): void {
  const next = future.value[0];
  if (!next) return;
  future.value = future.value.slice(1);
  past.value = [...past.value, output.value];
  output.value = next;
}

export function resetHistory(): void {
  past.value = [];
  future.value = [];
}
