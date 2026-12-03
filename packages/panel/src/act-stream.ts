import { followStream, type OpenedStream } from "@repo/host/follow-stream";
import { rendererFork } from "./renderer-runtime.js";

export function streamFrom<View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
): () => void {
  return rendererFork(followStream(open, take));
}
