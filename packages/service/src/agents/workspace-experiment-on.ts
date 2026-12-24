import type { DatabaseServices } from "@repo/database/core/query";
import { graduatedOnSince } from "@repo/database/models/workspace-experiment-store";
import { DESCRIPTIONS_GRADUATED_AT, GRADUATED_WORKSPACE_EXPERIMENT } from "@repo/settings";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";

export function descriptionsDatedFrom(
  workspaceId: string,
): Effect.Effect<number, never, DatabaseServices> {
  return graduatedOnSince(workspaceId, GRADUATED_WORKSPACE_EXPERIMENT.DESCRIPTIONS).pipe(
    Effect.map(
      Option.match({
        onNone: () => DESCRIPTIONS_GRADUATED_AT,
        onSome: (since) => since.getTime(),
      }),
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => DESCRIPTIONS_GRADUATED_AT),
  );
}
