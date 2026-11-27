// End-to-end check in headless Chromium: build, serve under a GitHub Pages-style subpath, import
// real media, mosh it through the UI, export, and verify the MP4 with ffprobe and ffmpeg.
// Usage: bun scripts/e2e.ts   (CHROMIUM=/path/to/chrome picks the browser)
import { $ } from "bun";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { END_PADDING } from "../src/ui/timelineState.ts";

const root = new URL("..", import.meta.url).pathname;
const work = `${root}node_modules/.cache/e2e/`;
const base = "/web-datamoshing/";
const fps = 30;

await $`mkdir -p ${work} && rm -rf ${work}dist`;
await $`bun build ${root}index.html --outdir ${work}dist --minify`.quiet();

// A: H.264 with B-frames + AAC, 3 s. B: VP9 + Opus, 2 s. Both 16:9 sources into a 320×180 project.
const clipA = `${work}a.mp4`;
const clipB = `${work}b.webm`;
// C: dropped on the new-project dialog, which should take over its size and NTSC frame rate.
const clipC = `${work}c.mp4`;
await $`ffmpeg -v error -y -f lavfi -i testsrc2=size=640x360:rate=30:duration=3 -f lavfi -i sine=frequency=440:duration=3 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest ${clipA}`;
await $`ffmpeg -v error -y -f lavfi -i mandelbrot=size=640x360:rate=30,trim=duration=2 -f lavfi -i sine=frequency=660:duration=2 -c:v libvpx-vp9 -b:v 1M -c:a libopus -shortest ${clipB}`;
await $`ffmpeg -v error -y -f lavfi -i testsrc2=size=352x288:rate=30000/1001:duration=1 -c:v libx264 -pix_fmt yuv420p ${clipC}`;

const server = Bun.serve({
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith(base)) return new Response("not under base path", { status: 404 });
    const file = Bun.file(`${work}dist/${path.slice(base.length) || "index.html"}`);
    return file.size ? new Response(file) : new Response("missing", { status: 404 });
  },
});

function findChromium(): string {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const cache = `${homedir()}/.cache/ms-playwright`;
  const shell = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().at(-1);
  if (!shell) throw new Error("No Playwright Chromium found; set CHROMIUM.");
  return `${cache}/${shell}/chrome-headless-shell-linux64/chrome-headless-shell`;
}

const browser = await chromium.launch({ executablePath: findChromium(), args: ["--autoplay-policy=no-user-gesture-required"] });
const problems: string[] = [];
const openPage = async () => {
  const opened = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  opened.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
  opened.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  opened.on("response", (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()} ${r.url()}`));
  return opened;
};
const page = await openPage();

const step = async (label: string, action: () => Promise<unknown>) => {
  process.stdout.write(`• ${label}… `);
  await action();
  console.log("ok");
};
const frameReadout = async () => Number((await page.locator(".timecode").textContent())!.match(/frame (\d+)/)![1]);
const press = async (key: string, times = 1) => {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
};
/** Timeline scale while fitted: the longest lane spans the output canvas minus the end padding. */
const fittedScale = async () => {
  const width = (await page.locator("canvas[data-lane=output]").boundingBox())!.width;
  const counts = await page.locator(".lane:not(.importing) .lane-meta").allTextContents();
  return (width - END_PADDING) / Math.max(...counts.map((text) => Number.parseInt(text)));
};
const timelineOverflows = () => page.evaluate(() => {
  const timeline = document.querySelector(".timeline")!;
  return timeline.scrollWidth > timeline.clientWidth;
});
const zoomSlider = () => page.locator(".zoom input").evaluate((input: HTMLInputElement) => ({ value: Number(input.value), min: Number(input.min) }));

try {
  await step("open app under subpath", () => page.goto(`http://localhost:${server.port}${base}`));
  await step("home page demo video plays", () => page.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>(".demo video");
    return video && video.readyState >= 2 && !video.paused;
  }));
  await step("create 320×180 project", async () => {
    await page.selectOption("select >> nth=0", "custom");
    await page.fill("input[type=number] >> nth=0", "320");
    await page.locator("input[type=number] >> nth=0").blur();
    await page.fill("input[type=number] >> nth=1", "180");
    await page.locator("input[type=number] >> nth=1").blur();
    await page.click("button[type=submit]");
    await page.waitForSelector(".editor");
  });
  await step("guide opens on the first project and steps through to Done", async () => {
    const guide = page.locator("dialog.guide");
    await guide.waitFor();
    const titles = [];
    for (;;) {
      titles.push(await guide.locator("h1").textContent());
      const next = guide.locator("button.primary");
      const label = await next.textContent();
      await next.click();
      if (label === "Done") break;
    }
    await guide.waitFor({ state: "detached" });
    if (titles.length !== 5) throw new Error(`guide steps: ${JSON.stringify(titles)}`);
  });
  await step("Guide button and ? reopen the guide, Escape and Skip close it", async () => {
    const guide = page.locator("dialog.guide");
    await page.click("button:text-is('Guide')");
    await guide.waitFor();
    await page.keyboard.press("Escape");
    await guide.waitFor({ state: "detached" });
    await page.keyboard.press("?");
    await guide.waitFor();
    await guide.locator("text=Skip").click();
    await guide.waitFor({ state: "detached" });
  });
  await step("import H.264 MP4 and VP9 WebM", async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.click("text=Import video…");
    await (await chooser).setFiles([clipA, clipB]);
    await page.waitForFunction(() => document.querySelectorAll(".lane.source:not(.importing)").length === 2, null, { timeout: 60_000 });
  });
  await step("append clip B to the output", async () => {
    await page.click(".lane.source >> nth=1 >> .lane-label");
    await page.click("text=Append range to output");
    await page.waitForFunction(() => document.querySelector(".lane.output .lane-meta")?.textContent?.startsWith("150 fr"));
  });
  await step("editor shortcuts are off while the guide is open", async () => {
    const guide = page.locator("dialog.guide");
    await page.keyboard.press("?");
    await guide.waitFor();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    const state = { play: await page.locator(".transport .play").textContent(), frame: await frameReadout() };
    await page.keyboard.press("Escape");
    await guide.waitFor({ state: "detached" });
    if (state.play !== "▶" || state.frame !== 0) throw new Error(`keys reached the editor under the guide: ${JSON.stringify(state)}`);
  });
  await step("split preview keeps the last selected clip on the right", async () => {
    const labels = () => page.locator(".preview-stage .pane-label").allTextContents();
    const clipName = (await page.locator(".lane.source >> nth=1 >> .lane-name").textContent())!;
    const check = async () => {
      const [left, right, ...rest] = await labels();
      if (rest.length || !left?.startsWith("Output") || !right?.includes(clipName)) throw new Error(`pane labels: ${JSON.stringify(await labels())}`);
    };
    await check();
    await page.click(".lane.output .lane-label");
    await check();
    if (!(await page.locator(".preview-stage >> nth=0").getAttribute("class"))?.includes("active")) throw new Error("output pane not active");
  });
  await step("delete the keyframe at the A→B cut", async () => {
    await page.click(".lane.output .lane-label");
    await press("Shift+ArrowRight");
    if ((await frameReadout()) !== 90) throw new Error(`expected the cut keyframe at 90, at ${await frameReadout()}`);
    await press("Delete");
    await page.waitForFunction(() => document.querySelector(".lane.output .lane-meta")?.textContent?.startsWith("149 fr"));
  });
  await step("bloom a P-frame ×20", async () => {
    await press("ArrowRight", 5);
    await page.fill(".bloom input", "20");
    await page.click(".bloom button");
    await page.waitForFunction(() => document.querySelector(".lane.output .lane-meta")?.textContent?.startsWith("169 fr"));
  });
  await step("replace output frame 40 with a keyframe from clip B", async () => {
    await press("ArrowLeft", 200);
    await press("ArrowRight", 40);
    await page.click(".lane.source >> nth=1 >> .lane-label");
    await press("ArrowRight", 10);
    await page.click("text=Use this frame as keyframe at output #40");
    await page.waitForFunction(() => !document.querySelector(".busy"));
    await page.click(".lane.output .lane-label");
    await page.waitForFunction(() => document.querySelector(".inspector .kind")?.textContent?.startsWith("I"));
  });
  await step("move, rotate, stretch and fade the inserted keyframe's picture", async () => {
    const units: Record<string, string> = { X: "px", Y: "px", "Scale X": "%", "Scale Y": "%", Rotation: "°", Opacity: "%" };
    const field = (label: string) => page.locator(".placement-controls").getByRole("spinbutton", { name: `${label} ${units[label]}`, exact: true });
    const settled = () => page.waitForFunction(() => !document.querySelector(".placement-draft"));
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 5 });
      await page.mouse.up();
      await settled();
    };
    const middle = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const position = async () => [Number(await field("X").inputValue()), Number(await field("Y").inputValue())];
    const center = middle((await page.locator(".placement-box").boundingBox())!);
    await drag(center, { x: center.x + 3, y: center.y + 2 });
    if ((await position()).join() !== "160,90") throw new Error(`a small move didn't snap back to the center: ${await position()}`);
    await page.keyboard.down("Control");
    await drag(center, { x: center.x + 20, y: center.y });
    await page.keyboard.up("Control");
    const [fineX] = await position();
    if (!(fineX! > 160 && fineX! < 170)) throw new Error(`a Ctrl move should move slowly without snapping: X = ${fineX}`);
    await drag(center, { x: center.x + 40, y: center.y + 30 });
    if (Number(await field("X").inputValue()) <= 160) throw new Error(`picture didn't move: X = ${await field("X").inputValue()}`);

    const pivot = middle((await page.locator(".placement-box").boundingBox())!);
    await page.keyboard.down("Shift");
    await drag(middle((await page.locator(".placement-rotate").boundingBox())!), { x: pivot.x + 100, y: pivot.y });
    await page.keyboard.up("Shift");
    if (Number(await field("Rotation").inputValue()) !== 90) throw new Error(`expected 90° snapped, got ${await field("Rotation").inputValue()}`);

    await field("Scale X").fill("150");
    await field("Scale X").press("Enter");
    await field("Opacity").fill("50");
    await field("Opacity").press("Enter");
    await page.click(".placement-controls button:has-text('Clip frame')");
    await page.waitForSelector(".placement-controls button.selected:has-text('Clip frame')");
    await settled();
    if ((await field("Scale X").inputValue()) !== "150" || (await field("Scale Y").inputValue()) !== "100") throw new Error("scale X/Y not independent");

    await page.click(".lane.output .lane-label");
    await press("Control+z");
    await page.waitForSelector(".placement-controls button.selected:has-text('Black')");
    await press("Control+Shift+z");
    await page.waitForSelector(".placement-controls button.selected:has-text('Clip frame')");
    if (!(await page.locator(".inspector .kind").textContent())?.startsWith("I")) throw new Error("placed frame is no longer a keyframe");
    await page.screenshot({ path: `${work}placement.png` });
  });
  await step("play the output", async () => {
    await press("ArrowLeft", 200);
    await press(" ");
    await page.waitForTimeout(1500);
    await press("Enter");
    const reached = await frameReadout();
    if (reached < 20) throw new Error(`playback only reached frame ${reached}`);
    await press(" ");
    await page.waitForTimeout(500);
    await press(" ");
    if ((await frameReadout()) !== reached) throw new Error(`stopping should return to frame ${reached}, at ${await frameReadout()}`);
  });
  await page.screenshot({ path: `${work}editor.png` });

  const exported = `${work}export.mp4`;
  await step("export MP4", async () => {
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await page.click("text=Export MP4");
    await (await download).saveAs(exported);
  });
  await step("verify export with ffprobe and ffmpeg", async () => {
    const probe = JSON.parse(await $`ffprobe -v error -show_streams -count_frames -of json ${exported}`.text());
    const video = probe.streams.find((s: { codec_type: string }) => s.codec_type === "video");
    const audio = probe.streams.find((s: { codec_type: string }) => s.codec_type === "audio");
    if (video?.codec_name !== "h264" || Number(video.nb_read_frames) !== 169) throw new Error(`video stream: ${JSON.stringify(video)}`);
    if (!audio) throw new Error("no audio stream");
    const duration = Number(audio.duration);
    if (Math.abs(duration - 169 / fps) > 0.1) throw new Error(`audio lasts ${duration}s, expected ${169 / fps}s`);
    const decode = await $`ffmpeg -hide_banner -v warning -i ${exported} -f null -`.quiet();
    if (decode.stderr.toString().trim()) throw new Error(`ffmpeg decode warnings:\n${decode.stderr}`);
    console.log(`(${video.codec_name} ${video.width}×${video.height} ${video.nb_read_frames} frames, ${audio.codec_name} ${duration.toFixed(2)}s)`);
  });
  await step("trim the end of segment B by dragging its edge", async () => {
    const box = (await page.locator("canvas[data-lane=output]").boundingBox())!;
    const scale = await fittedScale();
    const edgeX = box.x + 169 * scale - 1;
    const y = box.y + box.height / 2;
    await page.mouse.move(edgeX, y);
    await page.mouse.down();
    await page.mouse.move(edgeX - 5 * scale, y, { steps: 5 });
    await page.mouse.move(edgeX - 10 * scale, y, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector(".lane.output .lane-meta")?.textContent?.startsWith("159 fr"));
  });
  await step("a scrub on a source lane that drifts down stays a scrub", async () => {
    const source = (await page.locator(".lane.source >> nth=0 >> canvas").boundingBox())!;
    const target = (await page.locator("canvas[data-lane=output]").boundingBox())!;
    const length = await page.locator(".lane.output .lane-meta").textContent();
    await page.mouse.move(source.x + 20, source.y + 20);
    await page.mouse.down();
    await page.mouse.move(source.x + 80, source.y + 25, { steps: 5 });
    await page.mouse.move(source.x + 100, target.y + 40, { steps: 10 });
    const ghost = await page.locator(".drag-ghost").count();
    await page.mouse.up();
    if (ghost) throw new Error("the scrub turned into a drag");
    if ((await page.locator(".lane.output .lane-meta").textContent()) !== length) throw new Error("the scrub changed the output");
  });
  await step("drag a clip A frame onto output frame 120", async () => {
    const source = (await page.locator(".lane.source >> nth=0 >> canvas").boundingBox())!;
    const target = (await page.locator("canvas[data-lane=output]").boundingBox())!;
    const scale = await fittedScale();
    const sourceX = source.x + (30 + 0.5) * scale;
    const targetX = target.x + (120 + 0.5) * scale;
    await page.mouse.move(sourceX, source.y + 20);
    await page.mouse.down();
    await page.mouse.move(sourceX, source.y + 60, { steps: 5 });
    await page.mouse.move(targetX, target.y + 40, { steps: 10 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll(".edit-list li").length > 0 || document.querySelector(".inspector h2"));
    await page.click(".lane.output .lane-label");
    await page.waitForFunction(() => !document.querySelector(".busy"));
    await page.mouse.click(targetX, target.y + 40);
    await page.waitForFunction(() => document.querySelector(".inspector .kind")?.textContent?.startsWith("I"));
  });
  await step("zoom with Alt+wheel, then back out to fit", async () => {
    if (await timelineOverflows()) throw new Error("the fitted timeline scrolls horizontally");
    const target = (await page.locator("canvas[data-lane=output]").boundingBox())!;
    await page.mouse.move(target.x + target.width / 2, target.y + 40);
    await page.keyboard.down("Alt");
    await page.mouse.wheel(0, -500);
    await page.keyboard.up("Alt");
    await page.waitForFunction(() => {
      const timeline = document.querySelector(".timeline")!;
      return timeline.scrollWidth > timeline.clientWidth;
    });
    const zoomed = await zoomSlider();
    if (zoomed.value <= zoomed.min) throw new Error(`Alt+wheel didn't zoom in: ${JSON.stringify(zoomed)}`);
    await press("-", 20);
    const fitted = await zoomSlider();
    if (Math.abs(fitted.value - fitted.min) > 1e-6 || (await timelineOverflows())) throw new Error(`zooming out didn't refit: ${JSON.stringify(fitted)}`);
  });
  await page.screenshot({ path: `${work}editor-after-drag.png` });
  await step("drop a 29.97 fps video on the new-project dialog", async () => {
    const fresh = await openPage();
    await fresh.goto(`http://localhost:${server.port}${base}`);
    const bytes = [...new Uint8Array(await Bun.file(clipC).arrayBuffer())];
    const dataTransfer = await fresh.evaluateHandle((bytes) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], "c.mp4", { type: "video/mp4" }));
      return transfer;
    }, bytes);
    await fresh.dispatchEvent(".dialog-backdrop", "drop", { dataTransfer });
    await fresh.waitForSelector(".drop-source strong");
    const form = await fresh.evaluate(() => ({
      width: document.querySelector<HTMLInputElement>("input[type=number]")!.value,
      height: document.querySelectorAll<HTMLInputElement>("input[type=number]")[1]!.value,
      fps: document.querySelectorAll<HTMLSelectElement>("select")[1]!.selectedOptions[0]!.textContent,
    }));
    if (form.width !== "352" || form.height !== "288" || form.fps !== "29.97 fps (from video)") throw new Error(`form after drop: ${JSON.stringify(form)}`);
    await fresh.screenshot({ path: `${work}new-project-drop.png` });
    await fresh.click("button[type=submit]");
    await fresh.waitForFunction(() => document.querySelector(".lane.output .lane-meta")?.textContent?.startsWith("30 fr"), null, { timeout: 60_000 });
    const info = await fresh.locator(".project-info").textContent();
    if (!info?.startsWith("352×288 · 29.97 fps")) throw new Error(`project info: ${info}`);
    await fresh.close();
  });
  if (problems.length) throw new Error(problems.join("\n"));
  console.log(`\nAll checks passed. Screenshots: ${work}placement.png, ${work}editor.png, ${work}editor-after-drag.png, ${work}new-project-drop.png`);
} catch (error) {
  await page.screenshot({ path: `${work}failure.png` }).catch(() => undefined);
  console.error(`\n${error instanceof Error ? error.message : error}\n${problems.join("\n")}\nScreenshot: ${work}failure.png`);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
