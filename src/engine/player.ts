import { keyframeBefore } from "./layout.ts";
import type { Stream } from "./stream.ts";

/** Frames decoded past the requested one, so playback and stepping forward don't wait. */
const LOOKAHEAD = 6;
const MAX_QUEUE = 24;

/**
 * Shows any frame of a stream on a canvas. P-frames depend on everything since the last keyframe,
 * so a jump decodes from that keyframe and discards frames until the target. Stepping forward
 * continues the running decoder instead.
 */
export class FrameView {
  private decoder: VideoDecoder | null = null;
  private stream: Stream | null = null;
  private config: VideoDecoderConfig | null = null;
  /** Next stream index to send to the decoder. */
  private nextFeed = 0;
  /** Highest index the decoder has output since the last reset. */
  private lastOutput = -1;
  private wanted = -1;
  private flushing = false;
  private ahead = new Map<number, VideoFrame>();
  private current: VideoFrame | null = null;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onError: (message: string) => void,
  ) {
    this.ctx = canvas.getContext("2d")!;
  }

  setStream(stream: Stream | null, config: VideoDecoderConfig | null): void {
    this.stream = stream;
    this.config = config;
    this.reset(0);
    if (!stream) this.clear();
    else if (this.wanted >= 0) this.show(Math.min(this.wanted, stream.frames.length - 1));
  }

  show(index: number): void {
    const stream = this.stream;
    if (!stream || index < 0 || index >= stream.frames.length) return;
    this.wanted = index;
    const ready = this.ahead.get(index);
    if (ready) {
      this.ahead.delete(index);
      this.present(ready);
    }
    this.dropBefore(index);
    if (this.current?.timestamp === index) return this.feed();

    const start = keyframeBefore(stream.kinds, index);
    const passed = index <= this.lastOutput;
    const skipAhead = start > this.nextFeed;
    if (!this.decoder || passed || skipAhead) this.reset(start);
    this.feed();
  }

  /** Redraws the current frame after the canvas was resized. */
  redraw(): void {
    if (this.current) this.draw(this.current);
  }

  dispose(): void {
    this.reset(0);
    this.current?.close();
    this.current = null;
    if (this.decoder?.state !== "closed") this.decoder?.close();
    this.decoder = null;
  }

  private reset(start: number): void {
    for (const frame of this.ahead.values()) frame.close();
    this.ahead.clear();
    this.nextFeed = start;
    this.lastOutput = start - 1;
    this.flushing = false;
    if (!this.config) return;
    if (!this.decoder || this.decoder.state === "closed") this.decoder = this.createDecoder();
    else this.decoder.reset();
    this.decoder.configure(this.config);
  }

  private createDecoder(): VideoDecoder {
    const decoder = new VideoDecoder({
      output: (frame) => this.onOutput(frame),
      error: (error) => this.onError(`Decoding failed: ${error.message}`),
    });
    decoder.addEventListener("dequeue", () => this.feed());
    return decoder;
  }

  private feed(): void {
    const { decoder, stream } = this;
    if (!decoder || decoder.state !== "configured" || !stream) return;
    const last = Math.min(this.wanted + LOOKAHEAD, stream.frames.length - 1);
    while (this.nextFeed <= last && decoder.decodeQueueSize < MAX_QUEUE) {
      const i = this.nextFeed++;
      decoder.decode(new EncodedVideoChunk({ type: stream.kinds[i] === "idr" ? "key" : "delta", timestamp: i, data: stream.frames[i]! }));
    }
    // The decoder may hold back the last frames until flushed; at the stream end nothing else pushes them out.
    // A flush makes the decoder require a keyframe next, which `show` provides by resetting.
    if (this.nextFeed === stream.frames.length && this.lastOutput < this.wanted && !this.flushing) {
      this.flushing = true;
      decoder.flush().catch(() => undefined);
    }
  }

  private onOutput(frame: VideoFrame): void {
    const index = frame.timestamp;
    this.lastOutput = Math.max(this.lastOutput, index);
    if (index === this.wanted) this.present(frame);
    else if (index > this.wanted && index <= this.wanted + LOOKAHEAD) this.ahead.set(index, frame);
    else frame.close();
  }

  private present(frame: VideoFrame): void {
    if (this.current !== frame) this.current?.close();
    this.current = frame;
    this.draw(frame);
  }

  private dropBefore(index: number): void {
    for (const [i, frame] of this.ahead) {
      if (i < index) {
        frame.close();
        this.ahead.delete(i);
      }
    }
  }

  private draw(frame: VideoFrame): void {
    this.ctx.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
  }

  private clear(): void {
    this.current?.close();
    this.current = null;
    this.ctx.fillStyle = "#000";
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
