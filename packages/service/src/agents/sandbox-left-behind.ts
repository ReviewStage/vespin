import type { DatabaseServices } from "@repo/database/core/query";
import { recordSandboxLeftBehind } from "@repo/database/models/sandbox-release-tombstones";
import type { SandboxError, SandboxLeftBehind, SandboxService } from "@repo/sandbox";
import { Effect } from "effect";
import { homeOf } from "./sandbox-home.js";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";

const tombstoned = (api: Pick<SandboxService, "provider" | "namespace">, left: SandboxLeftBehind) =>
  recordSandboxLeftBehind(homeOf(api), left.instanceId).pipe(
    Effect.timeout(SANDBOX_RELEASE.RECORD_TIMEOUT),
    Effect.tap(() => Effect.logWarning(`${left.message}; its delete is left to the release sweep`)),
    Effect.catch((failure) =>
      Effect.logError(`${left.message}; its release was not recorded: ${failure._tag}`),
    ),
    Effect.annotateLogs({ sandboxName: left.instanceId, provider: api.provider }),
  );

export const leftBehindRecorded =
  (api: Pick<SandboxService, "provider" | "namespace">) =>
  <A, R>(
    created: Effect.Effect<A, SandboxError, R>,
  ): Effect.Effect<A, SandboxError, R | DatabaseServices> =>
    Effect.uninterruptibleMask((restore) =>
      Effect.catchTag(restore(created), "SandboxLeftBehind", (left) =>
        Effect.andThen(tombstoned(api, left), Effect.fail(left.cause)),
      ),
    );
