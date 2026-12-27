import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { backfillMessageParts, readMessagePartDrift } from "@repo/database/models/message-parts";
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
      values[WRITE_FLAG] ? backfillMessageParts : Effect.void,
      Effect.flatMap(readMessagePartDrift, (drift) => Console.log(JSON.stringify(drift))),
    ),
  );
  await disposeWebRuntime();
}
