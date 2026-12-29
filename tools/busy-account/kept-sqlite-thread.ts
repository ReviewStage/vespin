import { parentPort } from "node:worker_threads";
import { serveKeptStore } from "@repo/host/kept-sqlite-worker";
import { nodeSqlitePrimitives } from "@repo/host/node-sqlite";

const port = parentPort;

if (port === null) throw new Error("the kept SQLite thread runs as a worker");

serveKeptStore(
  {
    onMessage: (listener) => {
      port.on("message", listener);
    },
    postMessage: (message) => port.postMessage(message),
  },
  (file) => nodeSqlitePrimitives(file),
);
