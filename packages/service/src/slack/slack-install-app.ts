import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { spendIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  linkSlackInstallation,
  lockSlackMemberAs,
  reachedSlackInstallation,
  saveSlackBotToken,
  saveSlackMemberToken,
} from "@repo/database/models/slack-installation-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Data, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import { type HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { SqlClient } from "effect/sql";
import {
  INTEGRATION_REFUSED_LANDING,
  type InstallCallbackSeams,
  refusedInitiatorLanding,
  signedInAs,
} from "../auth/install-initiator.js";
import type { HostedEnvironment } from "../environment.js";
import {
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { hostedKeyRing } from "../orpc/base.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { SlackApp, type SlackAppSettings } from "./slack-app.js";
import {
  SLACK_CALL_AUTH,
  SLACK_CALL_OUTCOME,
  SLACK_METHOD,
  type SlackCallAuth,
  type SlackCallFailure,
  type SlackMethod,
  slackCallReading,
  slackCode,
} from "./slack-web-api.js";

const SLACK_ORIGIN = "https://slack.com";

const AUTHORIZE_PATH = "/oauth/v2/authorize";

const AUTHORIZE_QUERY = {
  CLIENT_ID: "client_id",
  SCOPE: "scope",
  USER_SCOPE: "user_scope",
  TEAM: "team",
  REDIRECT_URI: "redirect_uri",
  STATE: "state",
} as const;

export const SLACK_CALLBACK_QUERY = {
  CODE: "code",
  STATE: "state",
  ERROR: "error",
} as const;

const SLACK_ACCESS_DENIED = "access_denied";

export const SLACK_GRANT_CODE = /^[A-Za-z0-9._-]{1,256}$/u;

const SEE_OTHER = 303;

const SLACK = INTEGRATION_PROVIDER.SLACK;

const AccessSchema = Schema.Struct({
  access_token: Schema.String,
  scope: Schema.String,
  bot_user_id: Schema.String,
  app_id: Schema.String,
  team: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  enterprise: Schema.NullOr(Schema.Struct({ id: Schema.String })),
  is_enterprise_install: Schema.Boolean,
  authed_user: Schema.Struct({ id: Schema.String }),
});

type SlackAccess = typeof AccessSchema.Type;

const AuthTestSchema = Schema.Struct({ bot_id: Schema.String, url: Schema.String });

const MemberAccessSchema = Schema.Struct({
  authed_user: Schema.Struct({
    id: Schema.String,
    scope: Schema.String,
    access_token: Schema.String,
  }),
  team: Schema.NullOr(Schema.Struct({ id: Schema.String })),
});

export class SlackInstallFailure extends Data.TaggedError("SlackInstallFailure")<{
  readonly method: SlackMethod;
  readonly answered: boolean;
  readonly code?: string;
}> {
  override get message(): string {
    return `Slack ${this.answered ? "refused" : "did not answer"} ${this.method}${this.code === undefined ? "" : `: ${this.code}`}`;
  }
}

type SlackClientCredentials = Pick<SlackAppSettings, "clientId" | "clientSecret">;

function installFailureOf({ method, outcome, code }: SlackCallFailure): SlackInstallFailure {
  return new SlackInstallFailure({
    method,
    answered: outcome !== SLACK_CALL_OUTCOME.UNANSWERED,
    ...(code === undefined ? undefined : { code }),
  });
}

function slackInstallCall<A>(
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  schema: Schema.Codec<A, unknown>,
  auth: SlackCallAuth,
): Effect.Effect<A, SlackInstallFailure, HttpClient.HttpClient> {
  return slackCallReading(method, args, auth, schema).pipe(Effect.mapError(installFailureOf));
}

const RevokedSchema = Schema.Struct({ revoked: Schema.Boolean });

export function revokeSlackToken(
  token: Redacted.Redacted<string>,
): Effect.Effect<void, never, HttpClient.HttpClient> {
  return slackInstallCall(
    SLACK_METHOD.AUTH_REVOKE,
    {},
    RevokedSchema,
    SLACK_CALL_AUTH.bearer(token),
  ).pipe(
    Effect.asVoid,
    Effect.catch((failure) =>
      Effect.logWarning("Slack did not revoke a member's token", failure.message),
    ),
  );
}

export function slackInstallCallback(origin: string): string {
  return new URL(HOSTED_SERVICE_PATH.SLACK_OAUTH_CALLBACK, origin).toString();
}

export function slackAuthorizeUrl(
  clientId: string,
  scopes: readonly string[],
  state: string,
  redirectUri: string,
): string {
  const url = new URL(AUTHORIZE_PATH, SLACK_ORIGIN);
  url.searchParams.set(AUTHORIZE_QUERY.CLIENT_ID, clientId);
  url.searchParams.set(AUTHORIZE_QUERY.SCOPE, scopes.join(","));
  url.searchParams.set(AUTHORIZE_QUERY.REDIRECT_URI, redirectUri);
  url.searchParams.set(AUTHORIZE_QUERY.STATE, state);

  return url.toString();
}

export function slackMemberAuthorizeUrl(
  clientId: string,
  scopes: readonly string[],
  teamId: string,
  state: string,
  redirectUri: string,
): string {
  const url = new URL(AUTHORIZE_PATH, SLACK_ORIGIN);
  url.searchParams.set(AUTHORIZE_QUERY.CLIENT_ID, clientId);
  url.searchParams.set(AUTHORIZE_QUERY.USER_SCOPE, scopes.join(","));
  url.searchParams.set(AUTHORIZE_QUERY.TEAM, teamId);
  url.searchParams.set(AUTHORIZE_QUERY.REDIRECT_URI, redirectUri);
  url.searchParams.set(AUTHORIZE_QUERY.STATE, state);

  return url.toString();
}

export const landedOnSlackError = Effect.fn("web/slackInstallError")(function* (error: string) {
  if (error === SLACK_ACCESS_DENIED) return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  yield* Effect.logWarning(
    "Slack returned an install with an error",
    slackCode(error) ?? "unreadable",
  );

  return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
});

function exchangeCode(settings: SlackClientCredentials, code: string, redirectUri: string) {
  return slackInstallCall(
    SLACK_METHOD.OAUTH_V2_ACCESS,
    { code, redirect_uri: redirectUri },
    AccessSchema,
    SLACK_CALL_AUTH.client(settings.clientId, settings.clientSecret),
  );
}

const keepInstall = Effect.fn("web/slackKeepInstall")(function* (
  userId: string,
  organizationId: string,
  access: SlackAccess,
  team: GrantedSlackBot["team"],
  botId: string,
) {
  const ring = yield* hostedKeyRing;
  const client = yield* SqlClient.SqlClient;

  const kept = client.withTransaction(
    Effect.gen(function* () {
      yield* linkSlackInstallation({
        organizationId,
        teamId: team.id,
        teamName: team.name,
        teamUrl: team.url,
        userId,
      });

      yield* lockSlackMemberAs(organizationId, userId, access.authed_user.id);

      return yield* saveSlackBotToken(ring, {
        organizationId,
        teamId: team.id,
        token: Redacted.make(access.access_token),
        botUserId: access.bot_user_id,
        botId,
        appId: access.app_id,
        scopes: access.scope.split(",").filter((scope) => scope.length > 0),
        enterpriseId: access.enterprise?.id ?? null,
        isEnterpriseInstall: access.is_enterprise_install,
      });
    }),
  );

  return yield* hostedStoreOrUnavailable(kept);
});

interface GrantedSlackBot {
  readonly access: SlackAccess;
  readonly team: { readonly id: string; readonly name: string; readonly url: string };
  readonly botId: string;
}

export const grantedSlackBot = Effect.fn("web/grantedSlackBot")(function* (
  credentials: SlackClientCredentials,
  code: string,
  redirectUri: string,
): Effect.fn.Return<Option.Option<GrantedSlackBot>, SlackInstallFailure, HttpClient.HttpClient> {
  const access = yield* exchangeCode(credentials, code, redirectUri);

  if (access.team === null || access.is_enterprise_install) {
    yield* Effect.logWarning("Slack returned an org-wide install, which is not kept");

    return Option.none();
  }

  const token = Redacted.make(access.access_token);

  const bot = yield* slackInstallCall(
    SLACK_METHOD.AUTH_TEST,
    {},
    AuthTestSchema,
    SLACK_CALL_AUTH.bearer(token),
  );

  return Option.some({ access, team: { ...access.team, url: bot.url }, botId: bot.bot_id });
});

export const slackInstallFailureLanding = Effect.fn("web/slackInstallFailureLanding")(function* (
  failure: SlackInstallFailure,
) {
  yield* Effect.logWarning("Slack did not grant an install", failure.message);

  return failure.answered
    ? INTEGRATION_LANDING_STATUS.NOT_COMPLETED
    : INTEGRATION_LANDING_STATUS.UNAVAILABLE;
});

const grantedLanding = Effect.fn("web/slackGrantedLanding")(function* (
  settings: SlackAppSettings,
  userId: string,
  organizationId: string,
  code: string,
  redirectUri: string,
): Effect.fn.Return<
  IntegrationLandingStatus,
  SlackInstallFailure | HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | HostedEnvironment
> {
  const granted = yield* grantedSlackBot(settings, code, redirectUri);

  if (Option.isNone(granted)) return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  const { access, team, botId } = granted.value;

  const saved = yield* keepInstall(userId, organizationId, access, team, botId);

  return saved ? INTEGRATION_LANDING_STATUS.CONNECTED : INTEGRATION_LANDING_STATUS.UNAVAILABLE;
});

const memberGrantedLanding = Effect.fn("web/slackMemberGrantedLanding")(function* (
  settings: SlackAppSettings,
  userId: string,
  organizationId: string,
  code: string,
  redirectUri: string,
): Effect.fn.Return<
  IntegrationLandingStatus,
  SlackInstallFailure | HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | HostedEnvironment
> {
  const access = yield* slackInstallCall(
    SLACK_METHOD.OAUTH_V2_ACCESS,
    { code, redirect_uri: redirectUri },
    MemberAccessSchema,
    SLACK_CALL_AUTH.client(settings.clientId, settings.clientSecret),
  );

  const installation = yield* hostedStoreOrUnavailable(
    reachedSlackInstallation(yield* memberDb(userId), organizationId),
  );

  if (
    Option.isNone(installation) ||
    access.team === null ||
    access.team.id !== installation.value.teamId
  ) {
    yield* Effect.logWarning("Slack granted a member for a team this workspace does not hold");

    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const ring = yield* hostedKeyRing;

  const saved = yield* hostedStoreOrUnavailable(
    saveSlackMemberToken(ring, {
      organizationId,
      userId,
      teamId: access.team.id,
      slackUserId: access.authed_user.id,
      token: Redacted.make(access.authed_user.access_token),
      scopes: access.authed_user.scope.split(",").filter((scope) => scope.length > 0),
    }),
  );

  return saved ? INTEGRATION_LANDING_STATUS.CONNECTED : INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
});

const SLACK_GRANT = { WORKSPACE: "workspace", MEMBER: "member" } as const;

interface SpentSlackIntent {
  readonly grant: (typeof SLACK_GRANT)[keyof typeof SLACK_GRANT];
  readonly userId: string;
  readonly organizationId: string;
}

const spentSlackIntent = Effect.fn("web/spentSlackIntent")(function* (
  state: string,
): Effect.fn.Return<Option.Option<SpentSlackIntent>, StoreFailure, DatabaseServices> {
  const workspace = yield* spendIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK, state);

  if (Option.isSome(workspace)) {
    const { userId, organizationId } = workspace.value;

    return Option.some({ grant: SLACK_GRANT.WORKSPACE, userId, organizationId });
  }

  const member = yield* spendIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK_MEMBER, state);

  return Option.map(member, ({ userId, organizationId }) => ({
    grant: SLACK_GRANT.MEMBER,
    userId,
    organizationId,
  }));
});

const callbackLanding = Effect.fn("web/slackCallbackLanding")(function* (
  seams: InstallCallbackSeams,
  request: Request,
  redirectUri: string,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | SlackApp | HttpClient.HttpClient | HostedEnvironment
> {
  const query = new URL(request.url).searchParams;
  const state = query.get(SLACK_CALLBACK_QUERY.STATE);

  if (state === null) return INTEGRATION_LANDING_STATUS.EXPIRED;

  const intent = yield* hostedStoreOrUnavailable(spentSlackIntent(state));

  if (Option.isNone(intent)) return INTEGRATION_LANDING_STATUS.EXPIRED;
  const { grant, userId, organizationId } = intent.value;
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, organizationId));

  if (
    Option.isNone(workspace) ||
    (grant === SLACK_GRANT.WORKSPACE && !managesWorkspace(workspace.value)) ||
    Option.isNone(yield* signedInAs(seams, request, userId))
  ) {
    return yield* refusedInitiatorLanding(seams, request, userId, INTEGRATION_REFUSED_LANDING);
  }

  const error = query.get(SLACK_CALLBACK_QUERY.ERROR);

  if (error !== null) return yield* landedOnSlackError(error);
  const code = query.get(SLACK_CALLBACK_QUERY.CODE);

  if (code === null || !SLACK_GRANT_CODE.test(code))
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  const settings = yield* Effect.result((yield* SlackApp).settings);

  if (Result.isFailure(settings)) return INTEGRATION_LANDING_STATUS.UNAVAILABLE;

  const landing = grant === SLACK_GRANT.WORKSPACE ? grantedLanding : memberGrantedLanding;

  const granted = yield* Effect.result(
    landing(settings.success, userId, organizationId, code, redirectUri),
  );

  if (Result.isSuccess(granted)) return granted.success;
  const failure = granted.failure;

  if (!(failure instanceof SlackInstallFailure)) return yield* Effect.fail(failure);

  return yield* slackInstallFailureLanding(failure);
});

const callbackEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const web = yield* Effect.orDie(HttpServerRequest.toWeb(request));
    const url = new URL(web.url);

    const status = yield* callbackLanding(seams, web, slackInstallCallback(url.origin)).pipe(
      Effect.catch(() => Effect.succeed(INTEGRATION_LANDING_STATUS.UNAVAILABLE)),
    );

    return HttpServerResponse.redirect(integrationLandingPath(SLACK, status), {
      status: SEE_OTHER,
    });
  });

export function slackInstallApp(
  seams: InstallCallbackSeams,
): WebRoutes<DatabaseServices | SlackApp | HttpClient.HttpClient | HostedEnvironment> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, HOSTED_SERVICE_PATH.SLACK_OAUTH_CALLBACK, callbackEndpoint(seams)),
    hostedNotFoundRoute,
  );
}
