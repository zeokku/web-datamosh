import { outputStream } from "../engine/stream.ts";
import { renderAudio } from "../media/audio.ts";
import { createCodecSetup } from "../media/encoder.ts";
import { exportMp4 } from "../media/export.ts";
import { importFiles } from "./actions.ts";
import { resetHistory } from "./history.ts";
import { clipById, clips, codec, layout, output, settings, view, withBusy } from "./store.ts";
import type { ProjectSettings } from "./types.ts";

/** Sets up a project with `next` and imports `files` into it. */
export async function createProject(next: ProjectSettings, files: readonly File[] = []): Promise<void> {
  const setup = await withBusy("Setting up the encoder…", () => createCodecSetup(next));
  if (!setup) return;
  codec.value = setup;
  clips.value = [];
  output.value = [];
  view.value = { lane: "output" };
  resetHistory();
  settings.value = next;
  await importFiles(files);
}

/** Renders the output to an MP4 blob; null when there is nothing decodable to export. */
export async function exportProject(): Promise<Blob | null> {
  const stream = outputStream.value;
  const project = settings.value;
  const setup = codec.value;
  if (!stream || !project || !setup) return null;
  const { audio, frames } = layout.value;
  const hasAudio = audio.some((piece) => clipById(piece.clipId)?.audio);
  const pcm = hasAudio ? renderAudio(audio, clips.value, project.fps, frames.length) : null;
  return (await withBusy("Exporting MP4…", () => exportMp4(stream, setup, project, pcm))) ?? null;
}
