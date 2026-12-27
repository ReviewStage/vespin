import { randomUUID } from "node:crypto";
import { recordScriptRun } from "@repo/database/models/workspace-sandbox-script-run-store";
import {
  CLOUD_SETUP_SCRIPT,
  type CloudSetupScript,
} from "@repo/features/workspace-sandbox-setup-wire";
import { Context, Duration, Effect } from "effect";
import { afterResponse } from "../http/after-response.js";
import { runningSandbox } from "./agent-repository-copy.js";

export interface AgentSetupRun {
  readonly agentId: string;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly running: string;
  readonly commandId: string;
  readonly results: string;
  readonly ranAt: number;
  readonly repositories: readonly string[];
  readonly recorded: number;
  readonly done: boolean;
}

interface SetupResult {
  readonly script: CloudSetupScript;
  readonly repository: string | null;
  readonly exitCode: number;
}

const RESULT_LINE = new RegExp(`^(${CLOUD_SETUP_SCRIPT.INSTALL}|\\d+) (\\d+)\\n`, "gmu");

export function setupResultsFile(): string {
  return `/tmp/vespin-setup-results-${randomUUID()}`;
}

function setupResultsIn(written: string, repositories: readonly string[]): readonly SetupResult[] {
  return [...written.matchAll(RESULT_LINE)].flatMap(([, ran, exit]): readonly SetupResult[] => {
    const exitCode = Number(exit);

    if (ran === CLOUD_SETUP_SCRIPT.INSTALL) {
      return [{ script: CLOUD_SETUP_SCRIPT.INSTALL, repository: null, exitCode }];
    }

    const repository = repositories[Number(ran)];

    return repository === undefined
      ? []
      : [{ script: CLOUD_SETUP_SCRIPT.SETUP, repository, exitCode }];
  });
}

export const agentSetupPolled = Effect.fn("web/agentSetupPolled")(function* (setup: AgentSetupRun) {
  const opened = yield* runningSandbox(setup.sessionId);

  if (opened === undefined || opened.place.running !== setup.running) {
    return { ...setup, done: true };
  }

  const { api, place } = opened;
  const exit = yield* api.commandExit(place, setup.commandId, Duration.zero);
  const read = yield* api.run(place, { command: "cat", args: [setup.results] });
  const results = setupResultsIn(read.stdout, setup.repositories);

  yield* Effect.forEach(
    results.slice(setup.recorded),
    (result) =>
      recordScriptRun({
        ...result,
        organizationId: setup.organizationId,
        agentId: setup.agentId,
        ranAt: new Date(setup.ranAt),
      }),
    { discard: true },
  );

  return { ...setup, recorded: results.length, done: exit !== null } satisfies AgentSetupRun;
});

interface AgentSetupRecordsService {
  readonly started: (setup: AgentSetupRun) => Effect.Effect<void>;
}

export const AgentSetupRecords = Context.Reference<AgentSetupRecordsService>(
  "@repo/service/AgentSetupRecords",
  {
    defaultValue: () => ({
      started: ({ agentId }) =>
        Effect.logDebug("a cloud setup's runs are recorded only on a Vercel deployment").pipe(
          Effect.annotateLogs({ agentId }),
        ),
    }),
  },
);

export const agentSetupRecorded = (setup: AgentSetupRun) =>
  Effect.flatMap(AgentSetupRecords, (records) =>
    afterResponse("a cloud setup's run record", records.started(setup)),
  );
