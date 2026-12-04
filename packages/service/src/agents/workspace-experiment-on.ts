import type { DatabaseServices } from "@repo/database/core/query";
import { accountExperimentOn, readAccountPreferences } from "@repo/database/models/account-store";
import { machineOwnerOf } from "@repo/database/models/machine-command-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import {
  graduatedOnSince,
  workspaceExperimentOn,
  workspaceExperimentsOf,
} from "@repo/database/models/workspace-experiment-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import {
  DESCRIPTIONS_GRADUATED_AT,
  EXPERIMENT,
  GRADUATED_WORKSPACE_EXPERIMENT,
  type WorkspaceExperiment,
} from "@repo/settings";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";

export function experimentOnIn(
  workspaceId: string,
  experiment: WorkspaceExperiment,
): Effect.Effect<boolean, never, DatabaseServices> {
  return workspaceExperimentOn(workspaceId, experiment).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => false),
  );
}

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
  readonly replyButtonsOn: boolean;
  readonly computerUseOn: boolean;
  readonly inboxOn: boolean;
  readonly customMcpServersOn: boolean;
}

export const NO_EXPERIMENT_ON: ExperimentsOn = {
  replyButtonsOn: false,
  computerUseOn: false,
  inboxOn: false,
  customMcpServersOn: false,
};

export interface ExperimentsOf {
  readonly organizationId: string;
  readonly userId: string;
  readonly taskId: string | null;
  readonly conversationId: string;
}

function inboxKeeperOf(agent: ExperimentsOf) {
  return Effect.gen(function* () {
    if (agent.taskId === null) return agent.userId;
    const header = yield* readTaskHeader(agent.userId, agent.taskId);
    const assignee = Option.getOrUndefined(header)?.assigneeId ?? null;

    if (assignee === null || assignee === agent.userId) return agent.userId;

    return (yield* isWorkspaceMember(assignee, agent.organizationId)) ? assignee : agent.userId;
  });
}

export function experimentsReadIn(
  agent: ExperimentsOf,
): Effect.Effect<Option.Option<ExperimentsOn>, never, DatabaseServices> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };

  return Effect.all(
    [
      workspaceExperimentsOf(agent.organizationId),
      readAccountPreferences(agent.userId),
      Effect.flatMap(machineOwnerOf(target), (owner) =>
        accountExperimentOn(owner, EXPERIMENT.COMPUTER_USE),
      ),
      Effect.flatMap(inboxKeeperOf(agent), (keeper) =>
        keeper === agent.userId
          ? Effect.succeed(Option.none())
          : Effect.map(readAccountPreferences(keeper), Option.some),
      ),
    ],
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map(([standings, starter, computerUseOn, assignee]) => {
      const on = (experiment: WorkspaceExperiment) =>
        standings.some((standing) => standing.experiment === experiment && standing.on);

      return Option.some({
        replyButtonsOn: on(EXPERIMENT.REPLY_BUTTONS),
        computerUseOn,
        inboxOn: Option.getOrElse(assignee, () => starter)?.preferences.inbox ?? true,
        customMcpServersOn: on(EXPERIMENT.CUSTOM_MCP_SERVERS),
      });
    }),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none<ExperimentsOn>()),
  );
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
