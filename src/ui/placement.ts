import { computed, signal } from "@preact/signals";
import { frameTarget, type LayerChange, layerEditAt, updateLayer } from "../state/actions.ts";
import { headOf, playing, view } from "../state/store.ts";
import type { KeyframeLayer } from "../state/types.ts";

/** A positionable keyframe, by where its edit lives. */
interface LayerRef {
  segmentId: string;
  source: number;
}

/** The positionable keyframe under the output playhead, while the output lane is selected and paused. */
export const placementTarget = computed((): (LayerRef & { layer: KeyframeLayer }) | null => {
  if (view.value.lane !== "output" || playing.value) return null;
  const target = frameTarget(headOf({ lane: "output" }));
  if (!target) return null;
  const ref = { segmentId: target.span.segment.id, source: target.frame.source };
  const edit = layerEditAt(ref.segmentId, ref.source);
  return edit && { ...ref, layer: edit.layer };
});

/**
 * Placement shown while a gesture is in progress and until its encode lands, so the picture follows
 * the pointer without encoding on every move and doesn't jump back while the keyframe is rebuilt.
 */
export const placementDraft = signal<(LayerRef & { layer: KeyframeLayer }) | null>(null);

const sameRef = (a: LayerRef, b: LayerRef): boolean => a.segmentId === b.segmentId && a.source === b.source;

/** The target's layer as it should be shown: the draft when there is one for it. */
export const shownLayer = computed((): KeyframeLayer | null => {
  const target = placementTarget.value;
  if (!target) return null;
  const draft = placementDraft.value;
  return draft && sameRef(draft, target) ? draft.layer : target.layer;
});

/** Shows `change` on the target without committing it. */
export function setDraft(change: LayerChange): void {
  const target = placementTarget.value;
  const layer = shownLayer.value;
  if (target && layer) placementDraft.value = { segmentId: target.segmentId, source: target.source, layer: { ...layer, ...change } };
}

/** Re-encodes the keyframe with the draft and drops the draft once that lands (unless a newer one replaced it). */
export async function commitDraft(): Promise<void> {
  const draft = placementDraft.value;
  if (!draft) return;
  const { placement, opacity, backdrop } = draft.layer;
  await updateLayer(draft.segmentId, draft.source, { placement, opacity, backdrop });
  if (placementDraft.value === draft) placementDraft.value = null;
}

export function applyChange(change: LayerChange): void {
  setDraft(change);
  void commitDraft();
}
