import { isKeyframe } from "../engine/layout.ts";
import { deleteKeyframe, duplicateFrame, frameTarget, makeKeyframe, removeSegment, replaceWithImage, restoreFrame } from "../state/actions.ts";
import { pickFiles } from "./files.ts";

export interface FrameAction {
  label: string;
  run: () => void;
  shortcut?: string;
  disabled?: boolean;
  /** Bloom presets: the context menu lists them, the inspector has its own count input. */
  bloomPreset?: boolean;
}

export const BLOOM_PRESETS = [5, 10, 20, 50];

/** What can be done to output frame `index`, for the context menu and the inspector. */
export function frameActions(index: number): FrameAction[] {
  const target = frameTarget(index);
  if (!target) return [];
  const { frame, span } = target;
  const actions: FrameAction[] = [];

  if (isKeyframe(frame.frame.kind)) {
    const inserted = frame.edit === "keyframe" && !isKeyframe(target.original.kind);
    actions.push({ label: inserted ? "Remove inserted keyframe (mosh)" : "Delete keyframe (mosh)", shortcut: "Del", disabled: index === 0, run: () => deleteKeyframe(index) });
  } else {
    actions.push({ label: "Make keyframe", shortcut: "K", run: () => void makeKeyframe(index) });
    for (const count of BLOOM_PRESETS) actions.push({ label: `Bloom ×${count}`, bloomPreset: true, run: () => duplicateFrame(index, count) });
  }
  actions.push({
    label: "Replace with image…",
    run: async () => {
      const [file] = await pickFiles("image/*", false);
      if (file) await replaceWithImage(index, file);
    },
  });
  if (frame.edit && frame.edit !== "delete") actions.push({ label: frame.edit === "duplicate" ? "Remove bloom" : "Restore original frame", run: () => restoreFrame(span.segment.id, frame.source) });
  actions.push({ label: "Remove segment", run: () => removeSegment(span.segment.id) });
  return actions;
}
