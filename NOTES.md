# Notes

## Why every clip is re-encoded on import

Splicing a keyframe from one video into another only decodes if both streams share one SPS/PPS: P-frames are parsed against the active headers (`log2_max_frame_num`, POC type, reference count, entropy mode). The browser encoder can't reproduce a foreign encoder's headers, so all clips and all inserted keyframes are encoded by one WebCodecs encoder config per project. `assertSameHeaders` checks every encode against the project's `avcC`. Keyframe replacement works from pixels: the source frame (or an image) is decoded and encoded again as an IDR with that config.

## Positionable keyframe pictures

Keyframes from an image or another clip's frame keep their source picture (full resolution) in `edit.layer` with its placement, opacity and backdrop. Each change recomposes the pixels and encodes a new IDR with the project's encoder, so placement never breaks the shared SPS/PPS. While a gesture is in progress, the output pane draws the composite itself (`placementDraft`, `drawLayer`) instead of encoding on every pointer move, and it keeps doing so until the encode lands so the picture doesn't jump back. Wheel scaling commits after a 300 ms pause, so one wheel spin is one undo step. "Make keyframe" and clean-cut keyframes have no layer: they are the clip's own frame, and there's nothing to position.

## frame_num renumbering is required, not cosmetic

Deleting an IDR or duplicating a P-frame leaves a `frame_num` gap. ffmpeg's decoder then silently drops frames (21 of 29 decoded in the `h264.test.ts` case) and logs "Frame num gap" only at `-v debug`. `src/h264/renumber.ts` rewrites `frame_num` and `pic_order_cnt_lsb` in place (both fixed-width), so the edited stream is spec-valid and decodes identically everywhere. This is why export is a plain remux.

## WebCodecs H.264 encoder behaviour (Chromium 159, headless shell, Linux)

- `avc1.42…`, `4d…` and `64…` are all supported with `prefer-software` (OpenH264). Separate encoder instances with one config emit byte-identical `avcC`, so a fresh encoder per inserted keyframe is safe.
- Output: no B-frames, every P-frame is a reference, POC type 2, `max_num_ref_frames` 1, `log2_max_frame_num` 15, CAVLC even for High profile.
- Forced keyframes (`encode(frame, { keyFrame: true })`) are honored, but OpenH264 also inserts IDRs on its own at scene changes. Frame types are therefore read back from the encoded slices, never assumed from the request.
- AAC encoding (`mp4a.40.2`) is unsupported in the headless shell on Linux; Opus works. Export falls back to Opus via `canEncodeAudio`. HEVC decode is unavailable there too.

## Bun bundler

- `bun build ./index.html` emits relative asset URLs (`./index-….js`), so `dist/` works under a GitHub Pages project subpath without a public-path option.
- The HTML bundler hashes and rewrites files referenced by `<link href>` (stylesheet, icon, apple-touch-icon) but leaves `<meta content>` untouched, and has no public-directory option. The social image (`og:image`, which must be an absolute URL with a stable name) therefore lives in `public/`, and the `build` script copies `public/` into `dist/`. `--minify` doesn't minify the HTML itself.
- Bun doesn't bundle `new Worker(new URL("./x.ts", import.meta.url))` for the browser: the URL is left pointing at an unbuilt `.ts` file (its docs say workers must be listed as extra entrypoints). Normalization therefore runs on the main thread. It's mostly async WebCodecs/mediabunny work; the main-thread cost is one `drawImage` per frame.

## Preact 11

The targeted event types (`TargetedPointerEvent`, `TargetedMouseEvent`, …) are exported from the `preact` package root, no longer from the `JSX` namespace.

Numeric `style` values get no `px` suffix: `setStyle` assigns `style[key] = value` as is, so `style={{ width: 300 }}` is silently ignored by the browser. Lengths must be strings (`` `${n}px` ``). Unitless properties and custom properties (`--hue`) are unaffected.

## Taking project settings from a dropped video

`probeVideo` (`src/media/probe.ts`) uses mediabunny's `getDisplayWidth`/`getDisplayHeight`, which already apply rotation and pixel aspect ratio, matching what `drawWithFit` draws on import. The frame rate comes from `computePacketStats(300)`: it counts packet durations too, so a prefix of the stream gives the exact rate. Measured rates still drift (29.97002…), so they snap to a whole number or an NTSC rate (n·1000/1001) and stay fractional in `ProjectSettings.fps`. The MP4 muxer turns them into a rational timescale (1001/30000), so a 29.97 fps project imports without resampling and exports at 29.97. In ffmpeg, `-display_rotation` is an input option: the test remuxes with `-display_rotation 90 -i plain.mp4 -c copy`.

## Videos in the README

GitHub strips a `<video>` tag that points at a file committed to the repo (its Markdown API renders `<video src="assets/demo.mp4">` as an empty `<p>`). A player only shows up for a video dragged into the README editor on github.com, which uploads it and inserts its URL. `assets/` holds the source videos outside `public/`, so the build doesn't deploy them to Pages. The home-page demo is a copy of `assets/demo.mp4` with the audio stripped (`ffmpeg -i assets/demo.mp4 -map 0:v -c copy -movflags +faststart src/demo.mp4`), imported from `NewProject.tsx`: Bun's file loader copies it into `dist/` with a hashed name and the import resolves to that relative URL, in the dev server too.
