/** Opens the browser's file picker; resolves with the chosen files (empty when cancelled). */
export function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

export const VIDEO_TYPES = "video/*,.mkv,.webm,.mov,.mp4,.m4v,.ts";

const isVideoFile = (file: File) => file.type.startsWith("video/") || /\.(mkv|webm|mov|mp4|m4v|ts)$/i.test(file.name);

/** The video files of a drop. */
export const droppedVideos = (e: DragEvent) => [...(e.dataTransfer?.files ?? [])].filter(isVideoFile);

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
