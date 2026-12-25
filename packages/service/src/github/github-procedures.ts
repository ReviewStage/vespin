import {
  claimGitHubConnectIntent,
  githubConnection,
  openGitHubConnectIntent,
} from "@repo/database/models/github-connection-store";
import { hostedOperations } from "@repo/features/contract";
import { GITHUB_CONNECT_PAGE } from "@repo/features/github-connection-wire";
import { Effect } from "effect";
import { sessionCredential } from "../auth/session-credential.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type SessionUserIdResolver,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, sessionMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { fileWindowOf } from "../tasks/task-files-procedures.js";
import type { GitHubUnlink } from "./github-unlink.js";
import {
  listWorkspaceRepositories,
  readPlaceFile,
  readPlaceIssue,
  readPlacePullRequest,
  readPlaceSkills,
  readPlaceTree,
  setWorkspaceAppRepositories,
  setWorkspaceAppRepository,
  setWorkspaceTokenRepositories,
  setWorkspaceTokenRepository,
  workspaceTokenRepositories,
} from "./workspace-repositories.js";

const UNLINK_REFUSAL = {
  SESSION_NOT_FRESH: "SESSION_NOT_FRESH",
  LAST_ACCOUNT: "FAILED_TO_UNLINK_LAST_ACCOUNT",
} as const;

export interface GitHubProcedureSeams {
  resolveUserId: UserIdResolver;
  resolveSessionUserId: SessionUserIdResolver;
  unlinkGitHub: GitHubUnlink;
}

function unlinkOrRefusal(unlink: ReturnType<GitHubUnlink>): Effect.Effect<void, HostedRefusal> {
  return unlink.pipe(
    Effect.catchTag(
      "UnknownError",
      () =>
        Effect.andThen(
          Effect.logWarning("GitHub unlink failed: UnknownError"),
          Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
        ),
      (refused): Effect.Effect<never, HostedRefusal> => {
        if (
          refused.status === HOSTED_HTTP_STATUS.UNAUTHORIZED ||
          refused.code === UNLINK_REFUSAL.SESSION_NOT_FRESH
        ) {
          return Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
        }

        return Effect.fail(
          refused.code === UNLINK_REFUSAL.LAST_ACCOUNT
            ? HOSTED_REFUSAL.NOT_PERMITTED
            : HOSTED_REFUSAL.UNAVAILABLE,
        );
      },
    ),
  );
}

export function githubProcedures(seams: GitHubProcedureSeams) {
  const signedIn = hosted.github.use(accountMiddleware(seams.resolveUserId));
  const inSession = hosted.github.use(sessionMiddleware(seams.resolveSessionUserId));

  const handlers = {
    connect: handle(hostedOperations["github.connect"], function* ({ db, request }) {
      const intent = yield* hostedStoreOrUnavailable(openGitHubConnectIntent(db));
      const url = new URL(GITHUB_CONNECT_PAGE.PATH, request.url);
      url.searchParams.set(GITHUB_CONNECT_PAGE.INTENT_PARAM, intent);

      return { url: url.toString() };
    }),
    claim: handle(hostedOperations["github.claim"], function* ({ input, db }) {
      const claim = yield* hostedStoreOrUnavailable(claimGitHubConnectIntent(db, input.intent));

      return { claim };
    }),
    connection: handle(hostedOperations["github.connection"], function* ({ db }) {
      return yield* hostedStoreOrUnavailable(githubConnection(db));
    }),
    disconnect: handle(hostedOperations["github.disconnect"], function* ({ db, request }) {
      const sessionHeaders = sessionCredential(request.headers);

      if (sessionHeaders === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

      yield* unlinkOrRefusal(seams.unlinkGitHub(sessionHeaders));

      return yield* hostedStoreOrUnavailable(githubConnection(db));
    }),
    repositories: handle(hostedOperations["github.repositories"], function* ({ input, db }) {
      return yield* listWorkspaceRepositories(db, input.workspaceId);
    }),
    tokenRepositories: handle(
      hostedOperations["github.tokenRepositories"],
      function* ({ input, db }) {
        return yield* workspaceTokenRepositories(db, input.workspaceId);
      },
    ),
    setTokenRepository: handle(
      hostedOperations["github.setTokenRepository"],
      function* ({ input, db }) {
        return yield* setWorkspaceTokenRepository(db, input);
      },
    ),
    setTokenRepositories: handle(
      hostedOperations["github.setTokenRepositories"],
      function* ({ input, db }) {
        return yield* setWorkspaceTokenRepositories(db, input);
      },
    ),
    setAppRepository: handle(
      hostedOperations["github.setAppRepository"],
      function* ({ input, db }) {
        return yield* setWorkspaceAppRepository(db, input);
      },
    ),
    setAppRepositories: handle(
      hostedOperations["github.setAppRepositories"],
      function* ({ input, db }) {
        return yield* setWorkspaceAppRepositories(db, input);
      },
    ),
    repositoryFile: handle(hostedOperations["github.repositoryFile"], function* ({ input, db }) {
      const window = yield* fileWindowOf(input);

      return yield* readPlaceFile(db, input, window);
    }),
    repositoryTree: handle(hostedOperations["github.repositoryTree"], function* ({ input, db }) {
      return yield* readPlaceTree(db, input, {
        path: input.path ?? "",
        ...(input.recursive === undefined ? undefined : { recursive: true }),
      });
    }),
    repositorySkills: handle(
      hostedOperations["github.repositorySkills"],
      function* ({ input, db }) {
        return yield* readPlaceSkills(
          db,
          input.workspaceId,
          input.repository ?? null,
          input.installed !== undefined,
        );
      },
    ),
    repositoryPullRequest: handle(
      hostedOperations["github.repositoryPullRequest"],
      function* ({ input, db }) {
        return { pullRequest: yield* readPlacePullRequest(db, input, input.number) };
      },
    ),
    repositoryIssue: handle(hostedOperations["github.repositoryIssue"], function* ({ input, db }) {
      return { issue: yield* readPlaceIssue(db, input, input.number) };
    }),
  };

  const inSessionRouter = inSession.router(handlers);

  return {
    ...signedIn.router(handlers),
    claim: inSessionRouter.claim,
    disconnect: inSessionRouter.disconnect,
  };
}
