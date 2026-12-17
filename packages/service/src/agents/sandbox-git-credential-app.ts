import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgent, readAgentStarter } from "@repo/database/models/agent-store";
import { type SandboxRegistry, UP_STATUSES } from "@repo/sandbox";
import { HTTP_METHOD } from "@repo/wire";
import { Duration, Effect, Layer, Option } from "effect";
import type { HttpClient } from "effect/http";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { GitHubApp } from "../github/github-app.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import { createRateBrake, RATE_BRAKE_BUCKET, type RateBrake } from "../http/rate-brake.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { recordedSandbox } from "./agent-sandbox-open.js";
import { CODER_REFUSAL } from "./coder-host/bounds.js";
import { agentGitHubCredential, CheckoutRefused } from "./coder-host/checkout.js";
import {
  GIT_CREDENTIAL_ACCESS,
  GIT_CREDENTIAL_ACCESS_PARAM,
  type GitCredentialAccess,
  githubCredentialAnswer,
} from "./github-credential.js";
import {
  type BoxClaims,
  boxGitCredentialClaims,
  boxGitCredentialKey,
  GIT_CREDENTIAL_PATH,
} from "./sandbox-git-credential-token.js";
import { sessionPlacedSandbox } from "./sandbox-placement.js";
import { presentedBearer } from "./workspace-mcp/bearer.js";

const GIT_CREDENTIAL_BRAKE = {
  bucket: RATE_BRAKE_BUCKET.SANDBOX_GIT_CREDENTIAL,
  windowMs: Duration.toMillis(Duration.minutes(10)),
  maxRequestsPerWindow: 120,
  maxTrackedUsers: 10_000,
} as const;

const ASK_BYTES = 4096;

const GITHUB_ASK = { PROTOCOL: "https", HOST: "github.com" } as const;

interface CredentialAsk {
  readonly protocol: string | undefined;
  readonly host: string | undefined;
  readonly path: string | undefined;
}

function credentialAskOf(bytes: Uint8Array): CredentialAsk {
  const fields = new Map(
    new TextDecoder()
      .decode(bytes)
      .split("\n")
      .flatMap((line) => {
        const at = line.indexOf("=");

        return at <= 0 ? [] : [[line.slice(0, at), line.slice(at + 1)] as const];
      }),
  );

  return { protocol: fields.get("protocol"), host: fields.get("host"), path: fields.get("path") };
}

function askedAccess(url: URL): GitCredentialAccess {
  return url.searchParams.get(GIT_CREDENTIAL_ACCESS_PARAM) === GIT_CREDENTIAL_ACCESS.READ
    ? GIT_CREDENTIAL_ACCESS.READ
    : GIT_CREDENTIAL_ACCESS.WRITE;
}

function credentialText(body: string): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.text(body, {
    status: HOSTED_HTTP_STATUS.OK,
    headers: { "cache-control": "no-store" },
  });
}

export const boxAgent = (claims: BoxClaims) =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandbox(claims.session);

    if (recorded === undefined || recorded.name !== claims.name) return Option.none<Agent>();
    const api = yield* sessionPlacedSandbox(claims.session);
    const standing = yield* api.get(claims.name);

    if (standing === undefined || !UP_STATUSES.has(standing.status)) return Option.none<Agent>();

    if (standing.running !== claims.running) return Option.none<Agent>();
    const starter = yield* readAgentStarter(recorded.agentId);

    if (Option.isNone(starter)) return Option.none<Agent>();

    return yield* readAgent(starter.value, recorded.agentId);
  });

const gitCredentialEndpoint = /* @__PURE__ */ Effect.fn("web/gitCredentialEndpoint")(function* (
  brake: RateBrake,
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

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const key = yield* boxGitCredentialKey;

  if (Option.isNone(key)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const bearer = presentedBearer(request);
  const claims = bearer === undefined ? undefined : boxGitCredentialClaims(key.value, bearer);

  if (claims === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

  if (!(yield* brake.check(claims.session))) {
    return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
  }

  const agent = yield* boxAgent(claims).pipe(
    Effect.tapError((failure) =>
      Effect.logWarning(`a sandbox's git credential ask was not read: ${failure._tag}`),
    ),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const ask = credentialAskOf(yield* readBodyBytesEffect(ASK_BYTES));

  if (ask.protocol !== GITHUB_ASK.PROTOCOL || ask.host !== GITHUB_ASK.HOST) {
    return credentialText("");
  }

  const target = { userId: agent.value.userId, conversationId: agent.value.conversationId };
  const access = askedAccess(new URL(request.url));
  const [rawOwner] = (ask.path ?? "").split("/");
  const askOwner = rawOwner === undefined || rawOwner === "" ? undefined : rawOwner;

  const minted = yield* hostedStoreOrUnavailable(
    agentGitHubCredential(target, agent.value, access, askOwner).pipe(
      Effect.catchTag("CheckoutRefused", (refused) => Effect.succeed(refused)),
    ),
  );

  if (minted instanceof CheckoutRefused && minted.reason === CODER_REFUSAL.GITHUB_UNAVAILABLE) {
    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  if (minted instanceof CheckoutRefused) {
    yield* Effect.logWarning(`a sandbox's git credential was not minted: ${minted.reason}`);
  }

  const credential = minted instanceof CheckoutRefused ? undefined : minted;

  const answer =
    credential === undefined ? undefined : githubCredentialAnswer(credential, ask.path);

  return credentialText(answer ?? "");
});

export function gitCredentialApp(): WebRoutes<
  DatabaseServices | SandboxRegistry | HttpClient.HttpClient | GitHubApp
> {
  const endpoint = gitCredentialEndpoint(createRateBrake(GIT_CREDENTIAL_BRAKE));

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, GIT_CREDENTIAL_PATH, hostedRefusing(endpoint)),
    hostedNotFoundRoute,
  );
}
