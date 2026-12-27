import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { runningAgentSandboxesOf } from "@repo/database/models/agent-sandboxes";
import {
  readWorkspaceSandboxVcpus,
  setWorkspaceSandboxVcpus,
} from "@repo/database/models/workspace-sandbox-size-store";
import { sandboxMemoryGb } from "@repo/features/sandbox-size";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { SANDBOX_STOP_AFTER, SandboxRegistry } from "@repo/sandbox";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import type { SandboxVcpus } from "@repo/wire";
import { Clock, DateTime, Duration, Effect } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import { sandboxStoppedForSize } from "../agents/coder-host/runner-sessions.js";
import { UNCHOSEN_SANDBOX_VCPUS } from "../agents/sandbox-home.js";
import { sessionPlacedSandbox, workspaceSandboxProvider } from "../agents/sandbox-placement.js";
import { afterResponse } from "../http/after-response.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";

const MOVE_CONCURRENCY = 4;

const workspaceSizable = (workspaceId: string) =>
  Effect.gen(function* () {
    const provider = yield* workspaceSandboxProvider(workspaceId);
    const sandbox = yield* (yield* SandboxRegistry).cloud(provider);

    return sandbox.capabilities.sizes;
  }).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

const sessionSizable = (sessionId: string) =>
  sessionPlacedSandbox(sessionId).pipe(
    Effect.map((sandbox) => sandbox.capabilities.sizes),
    Effect.orElseSucceed(() => false),
  );

export const readSandboxSize = Effect.fn("web/readSandboxSize")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSandboxSizeAnswer, HostedRefusal, DatabaseServices | SandboxRegistry> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return {
    vcpus: yield* hostedStoreOrUnavailable(
      readWorkspaceSandboxVcpus(workspace.id, UNCHOSEN_SANDBOX_VCPUS),
    ),
    sizable: yield* workspaceSizable(workspace.id),
  };
});

export const chooseSandboxSize = Effect.fn("web/chooseSandboxSize")(function* (
  db: MemberDatabase,
  workspaceId: string,
  vcpus: SandboxVcpus,
): Effect.fn.Return<WorkspaceSandboxSizeAnswer, HostedRefusal, DatabaseServices | SandboxRegistry> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

  if (!(yield* workspaceSizable(scoped.workspace.id)))
    return yield* Effect.fail(HOSTED_REFUSAL.SANDBOX_SIZE_FIXED);

  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(setWorkspaceSandboxVcpus(scoped, vcpus, now));

  return { vcpus, sizable: true };
});

export const sandboxesMovedTo = (workspaceId: string, from: number, to: number) =>
  from === to
    ? Effect.void
    : afterResponse(
        "a workspace's sandboxes moved to its new size",
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const usedSince = new Date(now - Duration.toMillis(SANDBOX_STOP_AFTER));

          const running = yield* Effect.filter(
            yield* runningAgentSandboxesOf(workspaceId, usedSince),
            (sandbox) => sessionSizable(sandbox.sessionId),
          );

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
  db: MemberDatabase,
  workspaceId: string,
  vcpus: SandboxVcpus,
) {
  const standing = yield* readSandboxSize(db, workspaceId);
  const chosen = yield* chooseSandboxSize(db, workspaceId, vcpus);
  yield* sandboxesMovedTo(workspaceId, standing.vcpus, chosen.vcpus);
  yield* settleWorkspaceSetupAsks(db.userId, workspaceId, SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX);

  return chosen;
});
