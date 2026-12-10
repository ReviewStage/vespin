import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  backfillLapsedResults,
  LAPSED_RESULTS_BACKFILL,
} from "@repo/service/integrations/integration-result-purge";
import { Console, Effect } from "effect";
import { disposeWebRuntime, runWeb } from "./runtime.js";

const DELETE_FLAG = "delete";

function modeOf(argv: readonly string[]) {
  const { values } = parseArgs({
    args: [...argv],
    options: { [DELETE_FLAG]: { type: "boolean", default: false } },
  });

  return values[DELETE_FLAG] ? LAPSED_RESULTS_BACKFILL.DELETE : LAPSED_RESULTS_BACKFILL.COUNT;
}

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  const mode = modeOf(process.argv.slice(2));

  await runWeb(
    Effect.flatMap(backfillLapsedResults(mode), (counts) =>
      Console.log(JSON.stringify({ mode, ...counts })),
    ),
  );
  await disposeWebRuntime();
}
