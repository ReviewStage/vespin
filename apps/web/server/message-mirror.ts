import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  backfillMessageMirror,
  readMessageMirrorDrift,
} from "@repo/database/models/message-mirror";
import { Console, Effect } from "effect";
import { disposeWebRuntime, runWeb } from "./runtime.js";

const WRITE_FLAG = "write";

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { [WRITE_FLAG]: { type: "boolean", default: false } },
  });

  await runWeb(
    Effect.andThen(
      values[WRITE_FLAG] ? backfillMessageMirror : Effect.void,
      Effect.flatMap(readMessageMirrorDrift, (drift) => Console.log(JSON.stringify(drift))),
    ),
  );
  await disposeWebRuntime();
}
