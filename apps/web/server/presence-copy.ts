import { copyPresence } from "@repo/database/models/presence-copy";
import { Console, Effect } from "effect";
import { disposeWebRuntime, runWeb } from "./runtime.js";

await runWeb(Effect.flatMap(copyPresence, (copied) => Console.log(JSON.stringify({ copied }))));

await disposeWebRuntime();
