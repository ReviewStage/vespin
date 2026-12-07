import { parentPort } from "node:worker_threads";
import { serveKeptSqlite } from "@repo/host/kept-sqlite-worker";
import { nodeSqlitePrimitives } from "@repo/host/node";

const port = parentPort;

if (port === null) throw new Error("the kept SQLite thread runs as a worker");

serveKeptSqlite(
  {
    onMessage: (listener) => {
      port.on("message", listener);
    },
    postMessage: (message) => port.postMessage(message),
  },
  (file) => nodeSqlitePrimitives(file),
);
