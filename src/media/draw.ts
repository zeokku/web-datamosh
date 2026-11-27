import type { KeyframeLayer, Placement, ProjectSettings } from "../state/types.ts";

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

interface Size {
  width: number;
  height: number;
}

/** The scale that letterboxes (fit) or center-crops (fill) a picture into the project frame; placement scales multiply it. */
export const baseScale = (settings: ProjectSettings, image: Size): number =>
  (settings.scale === "fit" ? Math.min : Math.max)(settings.width / image.width, settings.height / image.height);

/** Centered at the project's fit/fill scale, unrotated: how pictures were placed before they could be moved. */
export const defaultPlacement = (settings: ProjectSettings): Placement => ({ x: settings.width / 2, y: settings.height / 2, scaleX: 1, scaleY: 1, rotation: 0 });

export function newLayer(image: ImageBitmap, settings: ProjectSettings): KeyframeLayer {
  return { image, placement: defaultPlacement(settings), opacity: 1, backdrop: "black" };
}

/** The placed picture's unrotated size in project pixels. */
export function layerSize(settings: ProjectSettings, layer: Pick<KeyframeLayer, "image" | "placement">): Size {
  const base = baseScale(settings, layer.image);
  return { width: layer.image.width * base * layer.placement.scaleX, height: layer.image.height * base * layer.placement.scaleY };
}

/** Composes a layer onto a project-sized context: the backdrop, then the placed picture. */
export function drawLayer(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, settings: ProjectSettings, layer: KeyframeLayer): void {
  const { image, placement } = layer;
  const base = baseScale(settings, image);
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, settings.width, settings.height);
  if (layer.backdrop === "frame" && layer.backdropFrame) ctx.drawImage(layer.backdropFrame, 0, 0, settings.width, settings.height);
  ctx.imageSmoothingQuality = "high";
  ctx.globalAlpha = layer.opacity;
  ctx.translate(placement.x, placement.y);
  ctx.rotate((placement.rotation * Math.PI) / 180);
  ctx.scale(base * placement.scaleX, base * placement.scaleY);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  ctx.restore();
}

export function layerFrame(settings: ProjectSettings, layer: KeyframeLayer): VideoFrame {
  const { canvas, ctx } = projectCanvas(settings);
  drawLayer(ctx, settings, layer);
  return new VideoFrame(canvas, { timestamp: 0 });
}

/** A decoded frame as a bitmap that outlives it; closes the frame. */
export async function frameBitmap(frame: VideoFrame): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(frame);
  } finally {
    frame.close();
  }
}
