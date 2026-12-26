import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { githubImageOf } from "@repo/features/github-image";
import {
  GITHUB_REPOSITORIES_QUERY,
  githubRepositoryFullNameSchema,
} from "@repo/features/github-repositories-wire";
import { workspaceIdSchema } from "@repo/features/task-wire";
import { HTTP_METHOD, type UnparsedWireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Layer, Option, Result, type Scope } from "effect";
import { type HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { githubReadRefusal } from "../agents/asked-pull-request.js";
import { unparsedWire } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_BYTES_HEADERS,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  resolvedUserId,
  type UserIdResolver,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { type GitHubApp, markRefusedToken } from "./github-app.js";
import { githubImage } from "./github-images.js";
import { reachedRepository } from "./repository-pull-request.js";

const GITHUB_IMAGE_PATH = "/api/pull-requests/github-image";

const SRC_QUERY = "src";

export interface PullRequestsAppSeams {
  resolveUserId: UserIdResolver;
}

export type PullRequestsAppServices = DatabaseServices | GitHubApp | HttpClient.HttpClient;

type PullRequestsServices =
  | PullRequestsAppServices
  | HttpServerRequest.HttpServerRequest
  | Scope.Scope;

const queried = <A>(
  query: URLSearchParams,
  name: string,
  read: (value: UnparsedWireValue) => Result.Result<A, unknown>,
): Effect.Effect<A, HostedRefusal> => {
  const named = query.getAll(name);
  const asked = named.length === 1 ? read(unparsedWire(named[0])) : undefined;

  return asked === undefined || Result.isFailure(asked)
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed(asked.success);
};

const githubImageEndpoint = /* @__PURE__ */ Effect.fn("web/pullRequestGitHubImageEndpoint")(
  function* (
    seams: PullRequestsAppSeams,
  ): Effect.fn.Return<HttpServerResponse.HttpServerResponse, HostedRefusal, PullRequestsServices> {
    const incoming = yield* HttpServerRequest.HttpServerRequest;

    if (incoming.method !== HTTP_METHOD.GET) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
    const userId = yield* resolvedUserId(seams, request);
    const query = new URL(request.url).searchParams;
    const image = githubImageOf(query.get(SRC_QUERY) ?? "");

    if (image === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    const workspaceId = yield* queried(
      query,
      GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID,
      readEither(workspaceIdSchema),
    );

    const repository = yield* queried(
      query,
      GITHUB_REPOSITORIES_QUERY.REPOSITORY,
      readEither(githubRepositoryFullNameSchema),
    );

    const { bearer, access, subject } = yield* reachedRepository(yield* memberDb(userId), {
      workspaceId,
      repository,
    });

    const read = yield* githubReadRefusal(
      githubImage(bearer, subject.repository, image).pipe(markRefusedToken(access)),
    );

    if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return HttpServerResponse.uint8Array(read.value.bytes, {
      status: HOSTED_HTTP_STATUS.OK,
      contentType: read.value.contentType,
      headers: HOSTED_BYTES_HEADERS,
    });
  },
);

export function pullRequestsApp(seams: PullRequestsAppSeams): WebRoutes<PullRequestsAppServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, GITHUB_IMAGE_PATH, hostedRefusing(githubImageEndpoint(seams))),
    hostedNotFoundRoute,
  );
}
