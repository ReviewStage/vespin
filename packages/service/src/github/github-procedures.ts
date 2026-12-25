import {
  claimGitHubConnectIntent,
  githubConnection,
  openGitHubConnectIntent,
} from "@repo/database/models/github-connection-store";
import { GITHUB_CONNECT_PAGE } from "@repo/features/github-connection-wire";
import { Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type SessionUserIdResolver,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, sessionMiddleware } from "../orpc/base.js";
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

  return {
    connect: signedIn.connect.effect(function* ({ context }) {
      const intent = yield* hostedStoreOrUnavailable(openGitHubConnectIntent(context.userId));
      const url = new URL(GITHUB_CONNECT_PAGE.PATH, context.request.url);
      url.searchParams.set(GITHUB_CONNECT_PAGE.INTENT_PARAM, intent);

      return { url: url.toString() };
    }),
    claim: inSession.claim.effect(function* ({ context, input }) {
      const claim = yield* hostedStoreOrUnavailable(
        claimGitHubConnectIntent(input.intent, context.userId),
      );

      return { claim };
    }),
    connection: signedIn.connection.effect(function* ({ context }) {
      return yield* hostedStoreOrUnavailable(githubConnection(context.userId));
    }),
    disconnect: inSession.disconnect.effect(function* ({ context }) {
      yield* unlinkOrRefusal(seams.unlinkGitHub(context.sessionHeaders));

      return yield* hostedStoreOrUnavailable(githubConnection(context.userId));
    }),
    repositories: signedIn.repositories.effect(function* ({ context, input }) {
      return yield* listWorkspaceRepositories(context.userId, input.workspaceId);
    }),
    tokenRepositories: signedIn.tokenRepositories.effect(function* ({ context, input }) {
      return yield* workspaceTokenRepositories(context.userId, input.workspaceId);
    }),
    setTokenRepository: signedIn.setTokenRepository.effect(function* ({ context, input }) {
      return yield* setWorkspaceTokenRepository(context.userId, input);
    }),
    setTokenRepositories: signedIn.setTokenRepositories.effect(function* ({ context, input }) {
      return yield* setWorkspaceTokenRepositories(context.userId, input);
    }),
    setAppRepository: signedIn.setAppRepository.effect(function* ({ context, input }) {
      return yield* setWorkspaceAppRepository(context.userId, input);
    }),
    setAppRepositories: signedIn.setAppRepositories.effect(function* ({ context, input }) {
      return yield* setWorkspaceAppRepositories(context.userId, input);
    }),
    repositoryFile: signedIn.repositoryFile.effect(function* ({ context, input }) {
      const window = yield* fileWindowOf(input);

      return yield* readPlaceFile(context.userId, input, window);
    }),
    repositoryTree: signedIn.repositoryTree.effect(function* ({ context, input }) {
      return yield* readPlaceTree(context.userId, input, {
        path: input.path ?? "",
        ...(input.recursive === undefined ? undefined : { recursive: true }),
      });
    }),
    repositorySkills: signedIn.repositorySkills.effect(function* ({ context, input }) {
      return yield* readPlaceSkills(
        context.userId,
        input.workspaceId,
        input.repository ?? null,
        input.installed !== undefined,
      );
    }),
    repositoryPullRequest: signedIn.repositoryPullRequest.effect(function* ({ context, input }) {
      return { pullRequest: yield* readPlacePullRequest(context.userId, input, input.number) };
    }),
    repositoryIssue: signedIn.repositoryIssue.effect(function* ({ context, input }) {
      return { issue: yield* readPlaceIssue(context.userId, input, input.number) };
    }),
  };
}
