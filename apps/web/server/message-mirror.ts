import { pathToFileURL } from "node:url";
import { readMessageMirrorDrift } from "@repo/database/models/message-mirror";
import { Console, Effect } from "effect";
import { disposeWebRuntime, runWeb } from "./runtime.js";

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  await runWeb(
    Effect.flatMap(readMessageMirrorDrift, (drift) => Console.log(JSON.stringify(drift))),
  );
  await disposeWebRuntime();
}
