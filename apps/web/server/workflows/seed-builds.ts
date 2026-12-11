import type { HostWorkspaceSeedKey } from "@repo/database/models/host-workspace-seeds";
import { failureKind } from "@repo/runtime/effect";
import { HostSeedBuilds, seedBuilderName } from "@repo/service/agents/host-workspace-seed";
import { Effect, Layer } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { WORKFLOW_ID } from "./workflow-ids.js";

const buildStarted = (key: HostWorkspaceSeedKey) =>
  Effect.tryPromise(() =>
    start({ workflowId: WORKFLOW_ID.HOST_SEED_BUILD }, [key], {
      hook: { token: `host-seed:${seedBuilderName(key)}` },
    }),
  ).pipe(
    Effect.flatMap((run) => Effect.logInfo(`a Mac's workspace seed build started: ${run.runId}`)),
    Effect.catch((failure) =>
      HookConflictError.is(failure.cause)
        ? Effect.logDebug("a Mac's workspace seed build runs already")
        : Effect.logError(
            `a Mac's workspace seed build was not started: ${failureKind(failure.cause)}`,
          ),
    ),
    Effect.annotateLogs({ deviceId: key.deviceId }),
  );

export const hostSeedBuildsLayer = Layer.succeed(HostSeedBuilds, { started: buildStarted });
