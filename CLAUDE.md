# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Browser-only datamoshing editor (Preact + `@preact/signals`, WebCodecs, mediabunny), bundled by Bun with no framework or build config. Investigation results and the reasons behind non-obvious design decisions are in NOTES.md:

@NOTES.md

## Commands

- `bun run dev`: dev server (`bun ./index.html`)
- `bun run typecheck`: `tsc --noEmit`; there is no linter
- `bun test`: unit tests. They need `ffmpeg` on PATH, because the bitstream tests decode their output with the real ffmpeg.
- `bun test src/h264/h264.test.ts` runs one file; `bun test -t "<name>"` runs tests by name
- `bun run e2e` (`scripts/e2e.ts`): builds to `node_modules/.cache/e2e/`, serves it under `/web-datamoshing/` like GitHub Pages, drives the UI in a headless Chromium through playwright-core, then checks the exported MP4 with ffprobe/ffmpeg. It needs a Playwright `chromium_headless_shell` in `~/.cache/ms-playwright`, or `CHROMIUM=/path/to/chrome`.
- `bun run fixtures`: regenerates `test/fixtures/{a,b}.mp4` with x264. Both use the same settings, so they share one SPS/PPS.
- `bun run build`: static site in `dist/`. Pushing to `main` runs `.github/workflows/pages.yml`: typecheck, then tests, then build, then deploy to Pages.

## Architecture

The core invariant: every frame of every clip is an AVCC access unit, encoded with one shared encoder config per project (`CodecSetup`). Any frame can therefore be spliced next to any other, and export is a plain remux with no re-encode.

The data flows like this:

1. **Import** (`src/media/normalize.ts`): mediabunny decodes any source. Each frame is drawn at the project's size and fps, then re-encoded by WebCodecs (`src/media/encoder.ts`). `assertSameHeaders` rejects output whose avcC differs from the project's. Frame kinds come from parsing the slices (`src/h264/frame.ts`), never from what was requested of the encoder.
2. **State** (`src/state/`): module-level signals in `store.ts`. `clips` holds the source clips and their encoded frames. `output` is the output track: `Segment`s, each a source range `[in, out)` with `edits` keyed by source frame index (`delete`, `duplicate` (bloom), or `keyframe` with a replacement IDR; an image or another clip's frame also keeps a `layer` (picture, placement, opacity, backdrop) that `updateLayer` re-encodes when it's moved, from `src/ui/placement.ts` and `PlacementOverlay`). Changes to `output` go through `history.commit` so undo works; `draftOutput` holds uncommitted drag state. User operations live in `actions.ts`. They look segments up by id again after `await`, and `withStartKeyframe` encodes a "clean cut" IDR when a segment's in-point isn't a keyframe.
3. **Layout** (`src/engine/layout.ts`): `buildLayout`, a pure function, flattens segments and edits into the output frame sequence, plus audio pieces (stretched for bloom copies), deletion markers, and an error if the output doesn't start with an IDR.
4. **Stream** (`src/engine/stream.ts`): `outputStream` is the layout passed through `renumber` (`src/h264/renumber.ts`). It patches `frame_num` and `pic_order_cnt_lsb` in place, so deleted or duplicated frames still form a spec-valid stream. It assumes no B-frames.
5. **Consumers**: `FrameView` (`src/engine/player.ts`) shows any frame on a canvas. To seek it decodes from the keyframe before the target; to step forward it keeps using the running decoder. `src/ui/playback.ts` connects the output and source preview panes to it. `exportProject` → `src/media/export.ts` muxes the stream into an MP4, with audio rendered by `src/media/audio.ts`.

`src/h264/` is a minimal H.264 bitstream library covering only what this app needs: bit reader/writer, NAL/RBSP escaping, SPS/PPS/slice-header parsing, avcC. Its tests (`h264.test.ts`) run edited fixture streams through ffmpeg and assert that every frame decodes with no warnings.

`src/ui/` holds the Preact components. They read the store signals directly; separate `*State.ts` and helper modules keep the timeline interaction logic out of the components.

## Conventions

- tsconfig is strict, with `noUncheckedIndexedAccess`. Imports use explicit `.ts`/`.tsx` extensions (`allowImportingTsExtensions`, `verbatimModuleSyntax`).
- With Preact 11, numeric `style` lengths need explicit units (see NOTES.md).
