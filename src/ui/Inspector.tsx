import { useState } from "preact/hooks";
import type { FrameKind } from "../h264/frame.ts";
import { addSegment, duplicateFrame, frameTarget, markedRange, replaceWithClipFrame, restoreFrame, setMarks } from "../state/actions.ts";
import { defaultPlacement } from "../media/draw.ts";
import { clipById, headOf, layout, output, playhead, settings, view } from "../state/store.ts";
import type { Backdrop, Edit, Placement, SourceClip } from "../state/types.ts";
import { frameActions } from "./frameActions.ts";
import { wrapDegrees } from "./gesture.ts";
import { applyChange, commitDraft, setDraft, shownLayer } from "./placement.ts";

const KIND_LABELS: Record<FrameKind, string> = { idr: "I (keyframe)", i: "I (non-IDR)", p: "P (motion)", b: "B" };

export function Inspector() {
  const lane = view.value;
  return <aside class="inspector">{lane.lane === "output" ? <OutputInspector /> : <ClipInspector clip={clipById(lane.clipId)} />}</aside>;
}

function OutputInspector() {
  const index = playhead.value;
  const target = frameTarget(index);
  if (!target) {
    return (
      <>
        <h2>Output</h2>
        <p class="hint">Drag a marked range from a source lane onto the output track, or import a video to start.</p>
        <Legend />
      </>
    );
  }
  const { frame, span, clip } = target;
  const actions = frameActions(index);

  return (
    <>
      <h2>Output frame {index}</h2>
      <dl>
        <dt>Type</dt>
        <dd>
          <span class={`kind kind-${frame.frame.kind}`}>{KIND_LABELS[frame.frame.kind]}</span>
        </dd>
        <dt>Source</dt>
        <dd>
          {clip.name} #{frame.source}
          {frame.copies > 0 && ` (copy ${frame.copy} of ${frame.copies})`}
        </dd>
        <dt>Segment</dt>
        <dd>
          [{span.segment.in}–{span.segment.out}) · {span.end - span.start} fr
        </dd>
      </dl>
      <div class="actions">
        {actions
          .filter((action) => !action.bloomPreset)
          .map((action) => (
            <button key={action.label} disabled={action.disabled} onClick={action.run}>
              {action.label}
              {action.shortcut && <kbd>{action.shortcut}</kbd>}
            </button>
          ))}
      </div>
      {frame.frame.kind !== "idr" && <BloomControl key={index} index={index} current={frame.copies} />}
      <PlacementControls />
      <EditList segmentId={span.segment.id} />
      <Legend />
    </>
  );
}

function BloomControl({ index, current }: { index: number; current: number }) {
  const [count, setCount] = useState(current || 10);
  return (
    <div class="bloom">
      <label>
        Bloom: repeat ×
        <input type="number" min={0} max={500} value={count} onInput={(e) => setCount(Number(e.currentTarget.value))} />
      </label>
      <button onClick={() => duplicateFrame(index, count)}>Apply</button>
    </div>
  );
}

const BACKDROPS: [Backdrop, string][] = [
  ["black", "Black"],
  ["frame", "Clip frame"],
];

/** Position, scale, rotation, opacity and backdrop of a positionable keyframe's picture. */
function PlacementControls() {
  const [linked, setLinked] = useState(false);
  const layer = shownLayer.value;
  if (!layer) return null;
  const { placement, opacity, backdrop } = layer;
  const place = (change: Partial<Placement>) => applyChange({ placement: { ...placement, ...change } });
  const scaleX = (value: number) => place(linked ? { scaleX: value, scaleY: (placement.scaleY * value) / placement.scaleX } : { scaleX: value });
  const scaleY = (value: number) => place(linked ? { scaleY: value, scaleX: (placement.scaleX * value) / placement.scaleY } : { scaleY: value });
  const percent = (apply: (value: number) => void) => (value: number) => value > 0 && apply(value / 100);

  return (
    <div class="placement-controls">
      <h3>Picture placement</h3>
      <div class="fields">
        <NumberField label="X" unit="px" value={placement.x} onCommit={(x) => place({ x })} />
        <NumberField label="Y" unit="px" value={placement.y} onCommit={(y) => place({ y })} />
        <NumberField label="Scale X" unit="%" value={placement.scaleX * 100} onCommit={percent(scaleX)} />
        <NumberField label="Scale Y" unit="%" value={placement.scaleY * 100} onCommit={percent(scaleY)} />
      </div>
      <label class="check">
        <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.currentTarget.checked)} /> Keep X/Y scale ratio
      </label>
      <div class="fields">
        <NumberField label="Rotation" unit="°" value={placement.rotation} onCommit={(rotation) => place({ rotation: wrapDegrees(rotation) })} />
        <NumberField label="Opacity" unit="%" value={opacity * 100} onCommit={(value) => applyChange({ opacity: Math.min(1, Math.max(0, value / 100)) })} />
      </div>
      <input
        type="range"
        class="opacity"
        aria-label="Opacity"
        min={0}
        max={100}
        value={opacity * 100}
        onInput={(e) => setDraft({ opacity: Number(e.currentTarget.value) / 100 })}
        onChange={() => void commitDraft()}
      />
      <div class="row">
        <span class="label">Behind</span>
        {BACKDROPS.map(([value, label]) => (
          <button key={value} class={backdrop === value ? "selected" : ""} onClick={() => applyChange({ backdrop: value })}>
            {label}
          </button>
        ))}
      </div>
      <button onClick={() => applyChange({ placement: defaultPlacement(settings.value!), opacity: 1 })}>Reset placement</button>
    </div>
  );
}

function NumberField({ label, unit, value, onCommit }: { label: string; unit: string; value: number; onCommit: (value: number) => void }) {
  return (
    <label>
      <span>
        {label} <span class="unit">{unit}</span>
      </span>
      <input
        type="number"
        step="any"
        value={Math.round(value * 10) / 10}
        onChange={(e) => {
          const next = e.currentTarget.valueAsNumber;
          if (Number.isFinite(next)) onCommit(next);
        }}
      />
    </label>
  );
}

const describeEdit = (edit: Edit): string =>
  edit.kind === "delete" ? "Keyframe deleted" : edit.kind === "duplicate" ? `Bloom ×${edit.count}` : `Keyframe from ${edit.label}`;

function EditList({ segmentId }: { segmentId: string }) {
  const segment = output.value.find((s) => s.id === segmentId);
  const edits = Object.entries(segment?.edits ?? {}).map(([source, edit]) => [Number(source), edit] as const);
  if (!segment || edits.length === 0) return null;
  return (
    <div class="edit-list">
      <h3>Edits in this segment</h3>
      <ul>
        {edits
          .sort(([a], [b]) => a - b)
          .map(([source, edit]) => (
            <li key={source}>
              <span>
                #{source} {describeEdit(edit)}
              </span>
              <button class="link" onClick={() => restoreFrame(segment.id, source)}>
                restore
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

function ClipInspector({ clip }: { clip: SourceClip | undefined }) {
  if (!clip) return null;
  const lane = { lane: "clip", clipId: clip.id } as const;
  const head = headOf(lane);
  const kind = clip.frames[head]?.kind ?? "p";
  const [start, end] = markedRange(clip);
  const outputHead = headOf({ lane: "output" });
  const hasOutput = layout.value.frames.length > 0;

  return (
    <>
      <h2 title={clip.name}>{clip.name}</h2>
      <dl>
        <dt>Frame</dt>
        <dd>
          {head} / {clip.frames.length - 1} · <span class={`kind kind-${kind}`}>{KIND_LABELS[kind]}</span>
        </dd>
        <dt>Range</dt>
        <dd>
          [{start}–{end}) · {end - start} fr
        </dd>
        <dt>Audio</dt>
        <dd>{clip.audio ? "yes" : "none"}</dd>
      </dl>
      <div class="actions">
        <div class="row">
          <button onClick={() => setMarks(clip.id, { ...clip.marks, in: head })}>
            Set in <kbd>I</kbd>
          </button>
          <button onClick={() => setMarks(clip.id, { ...clip.marks, out: head + 1 })}>
            Set out <kbd>O</kbd>
          </button>
          <button onClick={() => setMarks(clip.id, { in: null, out: null })}>Clear</button>
        </div>
        <button onClick={() => void addSegment(clip.id, start, end)}>Append range to output</button>
        <button disabled={!hasOutput} onClick={() => void replaceWithClipFrame(outputHead, clip.id, head)}>
          Use this frame as keyframe at output #{outputHead}
        </button>
      </div>
      <p class="hint">Drag down from a lane onto the output track: inside the marked range it inserts the range, elsewhere it drops this frame's pixels onto an output frame as a new keyframe.</p>
      <Legend />
    </>
  );
}

function Legend() {
  return (
    <div class="legend">
      <span class="swatch idr" /> keyframe <span class="swatch p" /> P-frame <span class="swatch key-edit" /> inserted keyframe <span class="swatch dup" /> bloom <span class="swatch del" /> deleted
    </div>
  );
}
