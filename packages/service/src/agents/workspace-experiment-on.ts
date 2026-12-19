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

export interface ExperimentsOn {
  readonly inboxOn: boolean;
}

export const NO_EXPERIMENT_ON: ExperimentsOn = {
  inboxOn: true,
};

export interface ExperimentsOf {
  readonly organizationId: string;
  readonly userId: string;
  readonly taskId: string | null;
  readonly conversationId: string;
}

export function experimentsReadIn(
  _agent: ExperimentsOf,
): Effect.Effect<Option.Option<ExperimentsOn>, never, DatabaseServices> {
  return Effect.succeed(Option.some(NO_EXPERIMENT_ON));
}

export function experimentsOnIn(
  agent: ExperimentsOf,
): Effect.Effect<ExperimentsOn, never, DatabaseServices> {
  return Effect.map(
    experimentsReadIn(agent),
    Option.getOrElse(() => NO_EXPERIMENT_ON),
  );
}

export const EXPERIMENT_OFF_REFUSAL = "This tool is not available here.";
