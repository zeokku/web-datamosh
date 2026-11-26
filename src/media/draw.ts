import type { ProjectSettings } from "../state/types.ts";

export function projectCanvas(settings: ProjectSettings): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  const canvas = new OffscreenCanvas(settings.width, settings.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, settings.width, settings.height);
  return { canvas, ctx };
}

/** mediabunny's fit mode for the project's scale setting. */
export const fitMode = (settings: ProjectSettings) => (settings.scale === "fit" ? "contain" : "cover");

export const THUMB_HEIGHT = 40;

export function thumbnail(source: OffscreenCanvas | VideoFrame, settings: ProjectSettings): Promise<ImageBitmap> {
  return createImageBitmap(source, {
    resizeHeight: THUMB_HEIGHT,
    resizeWidth: Math.round((THUMB_HEIGHT * settings.width) / settings.height),
    resizeQuality: "medium",
  });
}

/** An image file letterboxed (fit) or center-cropped (fill) onto a black project-sized frame. */
export async function imageFrame(file: Blob, settings: ProjectSettings): Promise<VideoFrame> {
  const image = await createImageBitmap(file);
  const { canvas, ctx } = projectCanvas(settings);
  const scale = (settings.scale === "fit" ? Math.min : Math.max)(settings.width / image.width, settings.height / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  ctx.drawImage(image, (settings.width - w) / 2, (settings.height - h) / 2, w, h);
  image.close();
  return new VideoFrame(canvas, { timestamp: 0 });
}
