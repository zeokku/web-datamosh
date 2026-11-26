import { notice, settings } from "../state/store.ts";
import { Editor } from "./Editor.tsx";
import { NewProject } from "./NewProject.tsx";

const supported = typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined";

export function App() {
  if (!supported) {
    return (
      <div class="dialog-backdrop">
        <div class="dialog">
          <h1>WebCodecs unavailable</h1>
          <p>This editor needs the WebCodecs API to encode and decode video. Use a current Chrome, Edge, Firefox or Safari.</p>
        </div>
      </div>
    );
  }
  if (settings.value) return <Editor />;
  return (
    <>
      <NewProject />
      {notice.value?.error && <div class="notice error">{notice.value.text}</div>}
    </>
  );
}
