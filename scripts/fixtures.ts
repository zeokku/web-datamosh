// Regenerates the tiny H.264 test clips in test/fixtures with the local ffmpeg.
// Same x264 settings for every clip, so they share one SPS/PPS like normalized clips do.
import { $ } from "bun";

const dir = new URL("../test/fixtures/", import.meta.url).pathname;
const x264 = ["-c:v", "libx264", "-profile:v", "baseline", "-bf", "0", "-x264-params", "keyint=10:min-keyint=10:scenecut=0", "-pix_fmt", "yuv420p"];
const clips = {
  a: "testsrc=size=64x64:rate=30:duration=1",
  b: "mandelbrot=size=64x64:rate=30,trim=duration=1",
};

for (const [name, source] of Object.entries(clips)) {
  await $`ffmpeg -v error -y -f lavfi -i ${source} ${x264} -an ${dir}${name}.mp4`;
}
