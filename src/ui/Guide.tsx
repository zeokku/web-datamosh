import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { closeGuide } from "./guideState.ts";

const STEPS: { title: string; body: ComponentChildren }[] = [
  {
    title: "Import clips",
    body: (
      <p>
        Drop videos anywhere or use <strong>Import video…</strong>. Each one is re-encoded to the project's format and becomes a source lane of keyframes <span class="swatch idr" /> and motion frames <span class="swatch p" />.
      </p>
    ),
  },
  {
    title: "Build the output",
    body: (
      <p>
        On a source lane, set the in and out points with <kbd>I</kbd> and <kbd>O</kbd>, then drag the range down onto the output track, or use <strong>Append range to output</strong>.
      </p>
    ),
  },
  {
    title: "Mosh",
    body: (
      <>
        <p>
          Select a keyframe on the output and press <kbd>Del</kbd>: the next shot's motion smears over the previous picture.
        </p>
        <p>
          <strong>Bloom</strong> repeats a motion frame <span class="swatch dup" />, so its movement keeps pushing the pixels.
        </p>
      </>
    ),
  },
  {
    title: "Insert pictures",
    body: (
      <>
        <p>
          Drag a frame from a source lane onto an output frame, or right-click it and choose <strong>Replace with image…</strong>, to insert it as a keyframe <span class="swatch key-edit" />.
        </p>
        <p>
          Move, scale and rotate the picture in the output pane; hold <kbd>Ctrl</kbd> to turn off snapping. Every edit is listed in the inspector and can be undone.
        </p>
      </>
    ),
  },
  {
    title: "Play and export",
    body: (
      <>
        <dl class="guide-keys">
          <dt>
            <kbd>Space</kbd>
          </dt>
          <dd>play / stop and return</dd>
          <dt>
            <kbd>Enter</kbd>
          </dt>
          <dd>pause here</dd>
          <dt>
            <kbd>←</kbd> <kbd>→</kbd>
          </dt>
          <dd>previous / next frame, with Shift: keyframe</dd>
          <dt>
            <kbd>Ctrl</kbd> <kbd>Z</kbd>
          </dt>
          <dd>undo, with Shift: redo</dd>
          <dt>
            <kbd>Alt</kbd> + wheel
          </dt>
          <dd>zoom the timeline</dd>
          <dt>right-click</dt>
          <dd>actions for an output frame</dd>
        </dl>
        <p>
          <strong>Export MP4</strong> saves the result. Reopen this guide with <strong>Guide</strong> or <kbd>?</kbd>.
        </p>
      </>
    ),
  },
];

export function Guide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => dialog.current!.showModal(), []);

  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;
  const close = () => dialog.current!.close();

  return (
    <dialog ref={dialog} class="guide" aria-labelledby="guide-title" onClose={closeGuide}>
      <p class="guide-count">
        Step {index + 1} of {STEPS.length}
      </p>
      <h1 id="guide-title">{step.title}</h1>
      <div class="guide-body">{step.body}</div>
      <footer>
        <span class="guide-dots">
          {STEPS.map((s, i) => (
            <button key={s.title} class={i === index ? "current" : ""} aria-label={`Step ${i + 1}: ${s.title}`} onClick={() => setIndex(i)} />
          ))}
        </span>
        {!last && (
          <button class="link" onClick={close}>
            Skip
          </button>
        )}
        <button onClick={() => setIndex(index - 1)} disabled={index === 0}>
          Back
        </button>
        <button class="primary" onClick={last ? close : () => setIndex(index + 1)}>
          {last ? "Done" : "Next"}
        </button>
      </footer>
    </dialog>
  );
}
