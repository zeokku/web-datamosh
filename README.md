# web-datamosh

# https://zeokku.github.io/web-datamosh/

![The Datamosh editor: a moshed output frame beside its source clip, above a timeline of I- and P-frames.](public/og.jpeg)

https://github.com/user-attachments/assets/af6d1293-fefa-49de-be91-d0310157c282

Online video datamoshing in your browser: import videos, see their I/P frames, and delete, bloom or swap keyframes between clips. The export is an MP4 with the mosh baked into a valid H.264 stream, so it plays the same in every player.

Runs entirely locally client-side on WebCodecs (Chromium first; Firefox and Safari best-effort).

## Develop

```sh
bun install
bun run dev        # dev server
bun test           # bitstream and layout tests (needs ffmpeg)
bun run e2e        # full UI run in headless Chromium (needs ffmpeg and a Playwright Chromium)
bun run build      # static site in dist/
```

## Deploy

Pushing to `main` runs `.github/workflows/pages.yml`, which tests, builds and publishes `dist/` to GitHub Pages. In the repository settings, set Pages → Source to "GitHub Actions".
