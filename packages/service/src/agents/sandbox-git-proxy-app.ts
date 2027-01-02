import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type BaseDriveWorkspace,
  workspaceDriveOwner,
} from "@repo/database/models/base-drive-repositories";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { type SandboxError, SandboxRegistry, UP_STATUSES } from "@repo/sandbox";
import { HTTP_METHOD, SANDBOX_PROVIDER } from "@repo/wire";
import { Cause, Duration, Effect, ErrorReporter, Layer, Option, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { GitHubApp } from "../github/github-app.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { createRateBrake, type RateBrake } from "../http/rate-brake.js";
import { RATE_LIMIT_SCOPE } from "../observability/rejections.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { CODER_REFUSAL } from "./coder-host/bounds.js";
import {
  CheckoutRefused,
  copiedRepositoryCredential,
  proxiedGitHubCredential,
} from "./coder-host/checkout.js";
import { GIT_CREDENTIAL_ACCESS, type RepositoryCredential } from "./github-credential.js";
import { hostVmSandbox } from "./machine/host-sandbox.js";
import { boxAgent } from "./sandbox-git-credential-app.js";
import {
  type BoxClaims,
  boxGitCredentialKey,
  boxGitProxyClaims,
  type SeedClaims,
  seedGitProxyClaims,
} from "./sandbox-git-credential-token.js";
import { inspectReceivePack } from "./sandbox-git-push-guard.js";
import {
  type OversizedPushIds,
  PUSH_SIZE,
  receivePackSize,
  SandboxPushOverBodyLimit,
} from "./sandbox-git-push-size.js";
import { presentedBearer } from "./workspace-mcp/bearer.js";

export const GIT_PROXY_PATH = "/api/sandbox/git-proxy";

const GITHUB_ORIGIN = "https://github.com";

const APP_USERNAME = "x-access-token";

const GIT_SERVICE = {
  UPLOAD_PACK: "git-upload-pack",
  RECEIVE_PACK: "git-receive-pack",
} as const;

const ALLOWED_SERVICES: ReadonlySet<string> = new Set(Object.values(GIT_SERVICE));

const GIT_PROXY_BRAKE = {
  scope: RATE_LIMIT_SCOPE.GIT_PROXY,
  windowMs: Duration.toMillis(Duration.minutes(10)),
  maxRequestsPerWindow: 600,
  maxTrackedUsers: 10_000,
} as const;

const OWNER_SEGMENT = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u;

const REPO_SEGMENT = /^[A-Za-z0-9._-]{1,100}$/u;

const FORWARDED_REQUEST_HEADERS: readonly string[] = [
  "accept",
  "accept-encoding",
  "cache-control",
  "content-encoding",
  "content-type",
  "git-protocol",
  "pragma",
  "user-agent",
];

const DROPPED_RESPONSE_HEADERS: ReadonlySet<string> = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
  "set-cookie",
]);

interface GitProxyTarget {
  readonly owner: string;
  readonly repo: string;
  readonly suffix: string;
  readonly upstreamUrl: string;
  readonly hasBody: boolean;
}

export interface GitProxySeams {
  readonly upstream?: typeof fetch;
}

function stripGitSuffix(segment: string): string {
  return segment.endsWith(".git") ? segment.slice(0, -".git".length) : segment;
}

function validRepoSegment(raw: string, stripped: string): boolean {
  return (
    raw !== "." &&
    raw !== ".." &&
    stripped.length > 0 &&
    stripped !== "." &&
    stripped !== ".." &&
    REPO_SEGMENT.test(stripped)
  );
}

function parseGitSegments(
  method: string,
  segments: readonly string[],
  searchParams: URLSearchParams,
): { readonly target: GitProxyTarget } | { readonly refusal: HostedRefusal } {
  const [owner, rawRepo, ...tail] = segments;

  if (owner === undefined || rawRepo === undefined || tail.length === 0) {
    return { refusal: HOSTED_REFUSAL.NOT_FOUND };
  }

  const repo = stripGitSuffix(rawRepo);

  if (!OWNER_SEGMENT.test(owner) || !validRepoSegment(rawRepo, repo)) {
    return { refusal: HOSTED_REFUSAL.INVALID_REQUEST };
  }

  const joined = tail.join("/");

  if (joined === "info/refs") {
    if (method !== HTTP_METHOD.GET) return { refusal: HOSTED_REFUSAL.METHOD_NOT_ALLOWED };
    const services = searchParams.getAll("service");
    const [service] = services;

    if (services.length !== 1 || service === undefined || !ALLOWED_SERVICES.has(service)) {
      return { refusal: HOSTED_REFUSAL.INVALID_REQUEST };
    }

    const suffix = `info/refs?service=${service}`;

    return {
      target: {
        owner,
        repo,
        suffix,
        upstreamUrl: `${GITHUB_ORIGIN}/${owner}/${repo}.git/${suffix}`,
        hasBody: false,
      },
    };
  }

  if (joined === GIT_SERVICE.UPLOAD_PACK || joined === GIT_SERVICE.RECEIVE_PACK) {
    if (method !== HTTP_METHOD.POST) return { refusal: HOSTED_REFUSAL.METHOD_NOT_ALLOWED };

    return {
      target: {
        owner,
        repo,
        suffix: joined,
        upstreamUrl: `${GITHUB_ORIGIN}/${owner}/${repo}.git/${joined}`,
        hasBody: true,
      },
    };
  }

  return { refusal: HOSTED_REFUSAL.NOT_FOUND };
}

function parseGitProxyTarget(
  method: string,
  url: URL,
): { readonly target: GitProxyTarget } | { readonly refusal: HostedRefusal } {
  const prefix = `${GIT_PROXY_PATH}/`;

  if (!url.pathname.startsWith(prefix)) return { refusal: HOSTED_REFUSAL.NOT_FOUND };

  return parseGitSegments(method, url.pathname.slice(prefix.length).split("/"), url.searchParams);
}

function rewrittenLocation(
  location: string,
  method: string,
  upstreamUrl: string,
  proxyOrigin: string,
): string | undefined {
  const resolved = Result.try(() => new URL(location, upstreamUrl));

  if (Result.isFailure(resolved) || resolved.success.origin !== GITHUB_ORIGIN) return undefined;

  const parsed = parseGitSegments(
    method,
    resolved.success.pathname.slice(1).split("/"),
    resolved.success.searchParams,
  );

  if ("refusal" in parsed) return undefined;

  return `${proxyOrigin}${GIT_PROXY_PATH}/${parsed.target.owner}/${parsed.target.repo}.git/${parsed.target.suffix}`;
}

function credentialPermitsRepo(
  credential: RepositoryCredential,
  owner: string,
  repo: string,
): boolean {
  if (credential.access.kind !== GITHUB_ACCESS.TOKEN) return true;

  return credential.fullName.toLowerCase() === `${owner}/${repo}`.toLowerCase();
}

function basicAuthHeader(token: Redacted.Redacted<string>): string {
  const encoded = Buffer.from(`${APP_USERNAME}:${Redacted.value(token)}`).toString("base64");

  return `Basic ${encoded}`;
}

function upstreamInit(
  request: Request,
  token: Redacted.Redacted<string> | undefined,
  body: ReadableStream<Uint8Array> | null,
): RequestInit & { readonly duplex?: "half" } {
  const headers = new Headers();

  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);

    if (value !== null) headers.set(name, value);
  }

  if (token !== undefined) headers.set("authorization", basicAuthHeader(token));

  return {
    method: request.method,
    headers,
    redirect: "manual",
    ...(body !== null ? { body, duplex: "half" } : undefined),
  };
}

function responseHeadersOf(upstream: Response): Headers {
  const connectionListed = new Set(
    (upstream.headers.get("connection") ?? "")
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0),
  );

  const headers = new Headers();

  for (const [name, value] of upstream.headers) {
    const lower = name.toLowerCase();

    if (DROPPED_RESPONSE_HEADERS.has(lower) || connectionListed.has(lower)) continue;
    headers.append(name, value);
  }

  headers.set("Vercel-CDN-Cache-Control", "no-store");

  return headers;
}

function noteOversizedPush(headers: Headers, ids: OversizedPushIds) {
  const size = receivePackSize(headers);

  if (size === PUSH_SIZE.WITHIN_LIMIT) return Effect.void;

  const logged =
    size === PUSH_SIZE.PROBED_OVER_LIMIT
      ? Effect.logWarning("a sandbox's git push is over the function body limit")
      : Effect.logInfo("a sandbox's git push over the function body limit reached the proxy");

  return Effect.andThen(
    logged.pipe(Effect.annotateLogs({ ...ids, pushSize: size })),
    size === PUSH_SIZE.PROBED_OVER_LIMIT
      ? ErrorReporter.report(Cause.fail(new SandboxPushOverBodyLimit({ ids })))
      : Effect.void,
  );
}

const seedBuilderOwner = ({ workspaceId, provider, name, running }: SeedClaims) =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;

    const api = yield* provider === SANDBOX_PROVIDER.HOST
      ? hostVmSandbox
      : registry.cloud(provider);

    const standing = yield* api.get(name);

    return standing !== undefined &&
      UP_STATUSES.has(standing.status) &&
      standing.running === running
      ? yield* workspaceDriveOwner(workspaceId)
      : Option.none();
  });

const callerStanding = Effect.fnUntraced(function* (
  claims: BoxClaims | undefined,
  seed: SeedClaims | undefined,
): Effect.fn.Return<
  Option.Option<
    | { readonly agent: Agent; readonly builder: undefined }
    | { readonly agent: undefined; readonly builder: BaseDriveWorkspace }
  >,
  SandboxError | StoreFailure,
  DatabaseServices | SandboxRegistry
> {
  if (claims !== undefined) {
    return Option.map(yield* boxAgent(claims), (agent) => ({ agent, builder: undefined }));
  }

  if (seed === undefined) return Option.none();

  return Option.map(yield* seedBuilderOwner(seed), (builder) => ({ agent: undefined, builder }));
});

const gitProxyEndpoint = /* @__PURE__ */ Effect.fn("web/gitProxyEndpoint")(function* (
  brake: RateBrake,
  upstream: typeof fetch,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  | HttpServerRequest.HttpServerRequest
  | DatabaseServices
  | SandboxRegistry
  | HttpClient.HttpClient
  | GitHubApp
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;
  const key = yield* boxGitCredentialKey;

  if (Option.isNone(key)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const bearer = presentedBearer(request);
  const claims = bearer === undefined ? undefined : boxGitProxyClaims(key.value, bearer);
  const seed = bearer === undefined ? undefined : seedGitProxyClaims(key.value, bearer);

  const caller = claims?.session ?? seed?.name;

  if (caller === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

  if (!(yield* brake.check(caller))) {
    return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
  }

  const parsed = parseGitProxyTarget(request.method, new URL(request.url));

  if ("refusal" in parsed) return yield* Effect.fail(parsed.refusal);
  const { target } = parsed;
  const repository = `${target.owner}/${target.repo}`;

  const found = yield* callerStanding(claims, seed).pipe(
    Effect.tapError((failure) =>
      Effect.logWarning(`a sandbox's git proxy ask was not read: ${failure._tag}`),
    ),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

  if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const { agent, builder } = found.value;
  const reads = target.suffix.endsWith(GIT_SERVICE.UPLOAD_PACK);

  if (builder !== undefined && !reads) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const inspection =
    target.suffix === GIT_SERVICE.RECEIVE_PACK
      ? yield* Effect.promise(() => inspectReceivePack(request))
      : ({ kind: "forward", body: target.hasBody ? request.body : null } as const);

  if (inspection.kind === "malformed") return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (agent !== undefined && target.suffix === GIT_SERVICE.RECEIVE_PACK) {
    yield* noteOversizedPush(request.headers, {
      agentId: agent.id,
      conversationId: agent.conversationId,
      userId: agent.userId,
      repository,
    });
  }

  if (inspection.kind === "refused") {
    yield* Effect.logWarning("a sandbox's push to pr-assets was refused");

    return HttpServerResponse.fromWeb(inspection.response);
  }

  const credential =
    agent === undefined
      ? copiedRepositoryCredential(builder, repository)
      : proxiedGitHubCredential(
          { userId: agent.userId, conversationId: agent.conversationId },
          agent,
          repository,
          reads ? GIT_CREDENTIAL_ACCESS.READ : GIT_CREDENTIAL_ACCESS.WRITE,
        );

  const minted = yield* hostedStoreOrUnavailable(
    credential.pipe(Effect.catchTag("CheckoutRefused", (refused) => Effect.succeed(refused))),
  );

  if (minted instanceof CheckoutRefused && minted.reason === CODER_REFUSAL.GITHUB_UNAVAILABLE) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  if (minted instanceof CheckoutRefused) {
    yield* Effect.logWarning(`a sandbox's git proxy credential was not minted: ${minted.reason}`);
  }

  const held =
    minted === undefined ||
    minted instanceof CheckoutRefused ||
    !credentialPermitsRepo(minted, target.owner, target.repo)
      ? undefined
      : minted.token;

  const answered = yield* Effect.tryPromise({
    try: (signal) =>
      upstream(target.upstreamUrl, {
        ...upstreamInit(request, held, inspection.body),
        signal,
      }),
    catch: () => HOSTED_REFUSAL.GITHUB_UNANSWERED,
  }).pipe(
    Effect.tapError(() => Effect.logWarning("a sandbox's git proxy upstream request failed")),
  );

  const headers = responseHeadersOf(answered);
  const location = answered.headers.get("location");

  if (location !== null) {
    const rewritten = rewrittenLocation(
      location,
      request.method,
      target.upstreamUrl,
      new URL(request.url).origin,
    );

    if (rewritten === undefined) {
      void answered.body?.cancel();

      return yield* Effect.fail(HOSTED_REFUSAL.GITHUB_UNANSWERED);
    }

    headers.set("location", rewritten);
  }

  return HttpServerResponse.fromWeb(
    new Response(answered.body, {
      status: answered.status,
      headers,
    }),
  );
});

export function gitProxyApp(
  seams: GitProxySeams = {},
): WebRoutes<DatabaseServices | SandboxRegistry | HttpClient.HttpClient | GitHubApp> {
  const endpoint = gitProxyEndpoint(
    createRateBrake(GIT_PROXY_BRAKE),
    seams.upstream ?? globalThis.fetch,
  );

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, `${GIT_PROXY_PATH}/*`, hostedRefusing(endpoint)),
    hostedNotFoundRoute,
  );
}
