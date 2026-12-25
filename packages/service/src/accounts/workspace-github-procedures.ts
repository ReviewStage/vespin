import { workspaceOf } from "@repo/database/models/workspace-store";
import { hostedOperations } from "@repo/features/contract";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Effect, Option } from "effect";
import { workspaceMacSeedsWarmed } from "../agents/host-workspace-seed.js";
import { GitHubApp } from "../github/github-app.js";
import {
  createConnectIntent,
  MOVE_OUTCOME,
  moveInstallationsAs,
} from "../github/github-installations.js";
import { logGitHubReadFailure } from "../github/github-refusal.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

const INSTALL_STATE_PARAM = "state";

export interface WorkspaceGithubProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceGithubProcedures(seams: WorkspaceGithubProcedureSeams) {
  const resource = hosted.workspaceGithub.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    connect: handle(hostedOperations["workspaceGithub.connect"], function* ({ input, userId, db }) {
      const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, input.workspaceId));

      if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      if (!managesWorkspace(workspace.value)) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      const app = yield* GitHubApp;

      const installUrl = yield* app.installUrl.pipe(
        Effect.catch((failure) =>
          Effect.andThen(logGitHubReadFailure(failure), Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)),
        ),
      );

      const state = yield* hostedStoreOrUnavailable(createConnectIntent(db, workspace.value.id));

      const url = new URL(installUrl);
      url.searchParams.set(INSTALL_STATE_PARAM, state);

      return { url: url.toString() };
    }),
    disconnect: handle(hostedOperations["workspaceGithub.disconnect"], function* () {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    }),
    move: handle(hostedOperations["workspaceGithub.move"], function* ({ input, db }) {
      const outcome = yield* hostedStoreOrUnavailable(
        moveInstallationsAs(db, input.sourceWorkspaceId, input.workspaceId),
      );

      if (outcome === MOVE_OUTCOME.NOT_FOUND) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      if (outcome === MOVE_OUTCOME.NOT_PERMITTED) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      yield* workspaceMacSeedsWarmed(input.sourceWorkspaceId);
      yield* workspaceMacSeedsWarmed(input.workspaceId);

      return { workspaceId: input.workspaceId };
    }),
  });
}
