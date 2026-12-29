import { serveKeptStore } from "@repo/host/kept-sqlite-worker";
import { nodeSqlitePrimitives } from "@repo/host/node-sqlite";
import { scriptPort } from "./script-port";

serveKeptStore(scriptPort(), (file) => nodeSqlitePrimitives(file));
