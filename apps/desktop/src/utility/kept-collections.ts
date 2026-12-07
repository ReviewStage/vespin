import { serveKeptSqlite } from "@repo/host/kept-sqlite-worker";
import { nodeSqlitePrimitives } from "@repo/host/node";

const { parentPort } = process;

serveKeptSqlite(
  {
    onMessage: (listener) => {
      parentPort.on("message", (event) => listener(event.data));
    },
    postMessage: (message) => parentPort.postMessage(message),
  },
  (file) => nodeSqlitePrimitives(file),
);
