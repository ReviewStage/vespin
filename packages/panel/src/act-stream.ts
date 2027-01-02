import { followStream, type OpenedStream } from "@repo/host/follow-stream";
import { rendererFork } from "./renderer-runtime.js";
import { withSyncTelemetry } from "./sync-telemetry.js";

export function streamFrom<View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
): () => void {
  return rendererFork(withSyncTelemetry(followStream(open, take)));
}
