import { serveKeptStore } from "@repo/host/kept-sqlite-worker";
import { nodeSqlitePrimitives } from "@repo/host/node";

const { parentPort } = process;

serveKeptStore(
  {
    onMessage: (listener) => {
      parentPort.on("message", (event) => listener(event.data));
    },
    postMessage: (message) => parentPort.postMessage(message),
  },
  (file) => nodeSqlitePrimitives(file),
);
