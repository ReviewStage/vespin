import {
  dropSandboxReleaseDue,
  recordSandboxReleaseDue,
} from "@repo/database/models/sandbox-release-tombstones";
import { Sandbox, type SandboxService, SandboxUnavailable } from "@repo/sandbox";
import { DateTime, Duration, Effect } from "effect";
import type { AgentSnapshotSource } from "../agents/coder-host/agent-image.js";
import { homeOf } from "../agents/sandbox-home.js";
import { leftBehindRecorded } from "../agents/sandbox-left-behind.js";
import { claimPooledSandbox } from "../agents/sandbox-pool.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";

const TAG_PURPOSE = "purpose";

const deleted = (api: SandboxService, sandboxName: string) =>
  api.delete(sandboxName).pipe(
    Effect.andThen(
      dropSandboxReleaseDue(homeOf(api), sandboxName).pipe(Effect.catch(logStoreFailure)),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(
        `A plan's sandbox delete failed and is left to the release sweep: ${failure._tag}: ${failure.message}`,
      ),
    ),
  );

const releaseRecorded = (api: SandboxService, sandboxName: string, lifetime: Duration.Duration) =>
  Effect.flatMap(DateTime.nowAsDate, (now) =>
    recordSandboxReleaseDue(
      homeOf(api),
      sandboxName,
      new Date(now.getTime() + Duration.toMillis(lifetime)),
    ),
  ).pipe(
    Effect.tapError(logStoreFailure),
    Effect.mapError(() => new SandboxUnavailable({ detail: "its release could not be recorded" })),
    Effect.onError(() => deleted(api, sandboxName)),
  );

export const planBoxClaimed = (
  from: AgentSnapshotSource,
  box: {
    readonly label: string;
    readonly purpose: string;
    readonly lifetime: Duration.Duration;
  },
) =>
  Effect.flatMap(Sandbox, (api) =>
    Effect.uninterruptibleMask((restore) =>
      restore(
        claimPooledSandbox(
          api,
          from.snapshotId,
          leftBehindRecorded(api)(
            api.create({
              label: box.label,
              from: { snapshotId: from.snapshotId },
              tags: { [TAG_PURPOSE]: box.purpose },
              env: {},
              lifetime: box.lifetime,
            }),
          ),
        ),
      ).pipe(Effect.tap(({ name }) => releaseRecorded(api, name, box.lifetime))),
    ),
  );

export const planBoxDeleted = (sandboxName: string) =>
  Effect.flatMap(Sandbox, (api) => deleted(api, sandboxName));

export const planBoxDeletedLater = (sandboxName: string) =>
  afterResponse("A plan's sandbox delete", planBoxDeleted(sandboxName));
