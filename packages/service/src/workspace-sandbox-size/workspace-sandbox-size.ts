import type { DatabaseServices } from "@repo/database/core/query";
import { runningAgentSandboxesOf } from "@repo/database/models/agent-sandboxes";
import {
  readWorkspaceSandboxVcpus,
  setWorkspaceSandboxVcpus,
} from "@repo/database/models/workspace-sandbox-size-store";
import { type SandboxVcpus, sandboxMemoryGb } from "@repo/features/sandbox-size";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import { SANDBOX_LEASE_TTL } from "@repo/sandbox";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Clock, DateTime, Duration, Effect } from "effect";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
import { sandboxStoppedForSize } from "../agents/coder-host/runner-sessions.js";
import { UNCHOSEN_SANDBOX_VCPUS } from "../agents/sandbox-home.js";
import { afterResponse } from "../http/after-response.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";

const MOVE_CONCURRENCY = 4;

export const readSandboxSize = Effect.fn("web/readSandboxSize")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSandboxSizeAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  return {
    vcpus: yield* hostedStoreOrUnavailable(
      readWorkspaceSandboxVcpus(workspace.id, UNCHOSEN_SANDBOX_VCPUS),
    ),
  };
});

export const chooseSandboxSize = Effect.fn("web/chooseSandboxSize")(function* (
  userId: string,
  workspaceId: string,
  vcpus: SandboxVcpus,
): Effect.fn.Return<WorkspaceSandboxSizeAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(setWorkspaceSandboxVcpus(workspace.id, vcpus, now));

  return { vcpus };
});

const sandboxesMovedTo = (workspaceId: string, from: number, to: number) =>
  from === to
    ? Effect.void
    : afterResponse(
        "a workspace's sandboxes moved to its new size",
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const usedSince = new Date(now - Duration.toMillis(SANDBOX_LEASE_TTL));
          const running = yield* runningAgentSandboxesOf(workspaceId, usedSince);
          const size = { memoryGb: sandboxMemoryGb(to), fromGb: sandboxMemoryGb(from) };

          yield* Effect.forEach(
            running,
            (sandbox) =>
              sandboxStoppedForSize(sandbox, size).pipe(
                Effect.catch((failure) =>
                  Effect.logWarning(
                    `a sandbox was not stopped for its workspace's new size: ${failure._tag}`,
                  ),
                ),
              ),
            { concurrency: MOVE_CONCURRENCY, discard: true },
          );
        }),
      );

export const sandboxResized = Effect.fn("web/sandboxResized")(function* (
  userId: string,
  workspaceId: string,
  vcpus: SandboxVcpus,
) {
  const standing = yield* readSandboxSize(userId, workspaceId);
  const chosen = yield* chooseSandboxSize(userId, workspaceId, vcpus);
  yield* sandboxesMovedTo(workspaceId, standing.vcpus, chosen.vcpus);
  yield* settleWorkspaceSetupAsks(userId, workspaceId, SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX);

  return chosen;
});
