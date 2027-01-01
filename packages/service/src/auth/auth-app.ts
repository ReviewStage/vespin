import type { DatabaseServices } from "@repo/database/core/query";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Effect, Layer, Option } from "effect";
import { type HttpMethod, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { readAccountPerson } from "../accounts/account-person.js";
import { type DeletionServices, withDeletionServices } from "../accounts/deletion-hooks.js";
import { inviteAcceptReported, signUpReported } from "../accounts/onboarding-events.js";
import { WelcomeMail } from "../accounts/welcome-mail.js";
import { type ChiefOfStaffServices, chiefOfStaffEnsured } from "../agents/chief-of-staff.js";
import { SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { hostedNotFoundRoute } from "../http/http-effect.js";
import { settleSetupAsks } from "../inbox/setup-asks.js";
import {
  AUTH_FAILURE,
  authFailed,
  RATE_LIMIT_SCOPE,
  rateLimitRejected,
} from "../observability/rejections.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { type AuthCount, recordAuthCount, withAuthCounts } from "./auth-counts.js";
import { AUTH_BASE_PATH } from "./auth-policy.js";

export const AUTH_PATH_PREFIX = `${AUTH_BASE_PATH}/`;

const AUTH_PATH_SET = `${AUTH_PATH_PREFIX}*`;

const WELL_KNOWN_METADATA = {
  AUTHORIZATION_SERVER: "oauth-authorization-server",
  OPENID_CONFIGURATION: "openid-configuration",
} as const;

export interface AuthMetadataPath {
  readonly path: string;
  readonly carried: string;
}

export const AUTH_SERVER_METADATA_PATHS: readonly AuthMetadataPath[] = Object.values(
  WELL_KNOWN_METADATA,
).map((name) => ({
  path: `/.well-known/${name}${AUTH_BASE_PATH}`,
  carried: `${AUTH_BASE_PATH}/.well-known/${name}`,
}));

const BODYLESS_METHOD = { HEAD: "HEAD" } as const satisfies Record<string, HttpMethod.HttpMethod>;

const RESPONSE_HEADER = { SET_COOKIE: "set-cookie" } as const;

export type WebRequestHandler = (request: Request) => Promise<Response>;

function bodylessAnswer(answer: Response): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.empty({
    status: answer.status,
    statusText: answer.statusText,
    headers: [...answer.headers].filter(([name]) => name !== RESPONSE_HEADER.SET_COOKIE),
  });
}

function workspaceOfSignUp(
  count: AuthCount,
  workspaces: WorkspaceSeams,
): Effect.Effect<void, never, DatabaseServices> {
  if (count.name !== SERVER_EVENT.ACCOUNT_SIGN_UP) return Effect.void;

  return catchAllButInterrupt(
    Effect.asVoid(ensurePersonalWorkspace(count.actor.userId, workspaces)),
    (cause) => Effect.logWarning(`Workspace not made at sign-up: ${causeKind(cause)}`),
  );
}

function chiefOfStaffOfJoin(count: AuthCount): Effect.Effect<void, never, ChiefOfStaffServices> {
  if (count.name !== SERVER_EVENT.WORKSPACE_INVITE_ACCEPT) return Effect.void;

  return chiefOfStaffEnsured(count.actor);
}

function setupOfGitHubLink(count: AuthCount): Effect.Effect<void, never, ChiefOfStaffServices> {
  if (count.name !== SERVER_EVENT.GITHUB_ACCOUNT_LINK) return Effect.void;

  return settleSetupAsks(count.actor.userId, INTEGRATION_PROVIDER.GITHUB);
}

function welcomeOfSignUp(count: AuthCount): Effect.Effect<void, never, DatabaseServices> {
  if (count.name !== SERVER_EVENT.ACCOUNT_SIGN_UP) return Effect.void;

  return Effect.gen(function* () {
    const mail = yield* Effect.serviceOption(WelcomeMail);

    if (Option.isNone(mail)) return;

    const person = yield* catchAllButInterrupt(readAccountPerson(count.actor.userId), (cause) =>
      Effect.as(Effect.logWarning(`Welcome email not sent: ${causeKind(cause)}`), undefined),
    );

    if (person === undefined) return;
    yield* mail.value.send(person);
  });
}

function onboardingOfCount(count: AuthCount): Effect.Effect<void, never, DatabaseServices> {
  switch (count.name) {
    case SERVER_EVENT.ACCOUNT_SIGN_UP:
      return signUpReported(count.actor.userId);
    case SERVER_EVENT.WORKSPACE_INVITE_ACCEPT:
      return inviteAcceptReported(count.actor.userId);
    case SERVER_EVENT.GITHUB_ACCOUNT_LINK:
      return Effect.void;
  }
}

function rejectionCounted(status: number): Effect.Effect<void> {
  switch (status) {
    case HOSTED_HTTP_STATUS.TOO_MANY_REQUESTS:
      return rateLimitRejected(RATE_LIMIT_SCOPE.AUTH);
    case HOSTED_HTTP_STATUS.UNAUTHORIZED:
    case HOSTED_HTTP_STATUS.FORBIDDEN:
      return authFailed(AUTH_FAILURE.REFUSED);
    default:
      return Effect.void;
  }
}

const authPassthrough = /* @__PURE__ */ Effect.fn("web/authPassthrough")(function* (
  handle: WebRequestHandler,
  workspaces: WorkspaceSeams,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest | ChiefOfStaffServices | DeletionServices
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;
  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const services = yield* Effect.context<DeletionServices>();

  const { answer, counts } = yield* Effect.promise(() =>
    withDeletionServices(services, () => withAuthCounts(() => handle(request))),
  );

  yield* rejectionCounted(answer.status);
  yield* Effect.forEach(counts, (count) => workspaceOfSignUp(count, workspaces), {
    discard: true,
  });
  yield* Effect.forEach(counts, chiefOfStaffOfJoin, { discard: true });
  yield* Effect.forEach(counts, setupOfGitHubLink, { discard: true });
  yield* Effect.forEach(counts, welcomeOfSignUp, { discard: true });
  yield* Effect.forEach(counts, onboardingOfCount, { discard: true });
  yield* Effect.forEach(counts, recordAuthCount, { discard: true });

  return incoming.method === BODYLESS_METHOD.HEAD
    ? bodylessAnswer(answer)
    : HttpServerResponse.raw(answer);
});

export function authApp(
  handle: WebRequestHandler,
  workspaces: WorkspaceSeams,
): WebRoutes<ChiefOfStaffServices | DeletionServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, AUTH_PATH_SET, authPassthrough(handle, workspaces)),
    hostedNotFoundRoute,
  );
}
