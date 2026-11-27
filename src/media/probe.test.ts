import { $ } from "bun";
import { expect, test } from "bun:test";
import { formatFps, probeVideo, projectSize, snapFrameRate } from "./probe.ts";

test("frame rates snap to whole and NTSC rates", () => {
  expect(snapFrameRate(29.97002997)).toBe(30 / 1.001);
  expect(snapFrameRate(23.9760239)).toBe(24 / 1.001);
  expect(snapFrameRate(59.94)).toBe(60 / 1.001);
  expect(snapFrameRate(25.0001)).toBe(25);
  expect(snapFrameRate(30)).toBe(30);
  expect(snapFrameRate(29.81234)).toBe(29.812);
});

test("frame rates print with at most three decimals", () => {
  expect(formatFps(30 / 1.001)).toBe("29.97");
  expect(formatFps(24 / 1.001)).toBe("23.976");
  expect(formatFps(25)).toBe("25");
});

test("sizes become even and fit the maximum", () => {
  expect(projectSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
  expect(projectSize(853, 479)).toEqual({ width: 854, height: 480 });
  expect(projectSize(7680, 4320)).toEqual({ width: 4096, height: 2304 });
});

test("probing reads the display size and the exact frame rate", async () => {
  const dir = `${import.meta.dir}/../../node_modules/.cache/probe-test/`;
  // Rotated 90°: the coded picture is 64×48, it's displayed as 48×64.
  await $`mkdir -p ${dir}`;
  await $`ffmpeg -v error -y -f lavfi -i testsrc=size=64x48:rate=30000/1001:duration=1 -c:v libx264 -pix_fmt yuv420p ${dir}plain.mp4`;
  await $`ffmpeg -v error -y -display_rotation 90 -i ${dir}plain.mp4 -c copy ${dir}rotated.mp4`;
  const file = new File([await Bun.file(`${dir}rotated.mp4`).arrayBuffer()], "probe.mp4", { type: "video/mp4" });
  expect(await probeVideo(file)).toEqual({ width: 48, height: 64, fps: 30 / 1.001 });
});
