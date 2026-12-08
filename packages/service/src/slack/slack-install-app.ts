import type { DatabaseServices } from "@repo/database/core/query";
import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { spendIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  linkSlackInstallation,
  saveSlackBotToken,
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
import {
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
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

const SLACK_ORIGIN = "https://slack.com";

const AUTHORIZE_PATH = "/oauth/v2/authorize";

const AUTHORIZE_QUERY = {
  CLIENT_ID: "client_id",
  SCOPE: "scope",
  REDIRECT_URI: "redirect_uri",
  STATE: "state",
} as const;

export const SLACK_CALLBACK_QUERY = {
  CODE: "code",
  STATE: "state",
  ERROR: "error",
} as const;

const SLACK_METHOD = {
  OAUTH_V2_ACCESS: "oauth.v2.access",
  AUTH_TEST: "auth.test",
} as const;

type SlackMethod = (typeof SLACK_METHOD)[keyof typeof SLACK_METHOD];

const SLACK_ACCESS_DENIED = "access_denied";

const SLACK_CODE_PATTERN = /^[a-z][a-z0-9_]{0,62}$/u;

export const SLACK_GRANT_CODE = /^[A-Za-z0-9._-]{1,256}$/u;

const SEE_OTHER = 303;

const SLACK = INTEGRATION_PROVIDER.SLACK;

const AnswerSchema = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.optionalKey(Schema.String),
});

const AccessSchema = Schema.Struct({
  access_token: Schema.String,
  scope: Schema.String,
  bot_user_id: Schema.String,
  app_id: Schema.String,
  team: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  enterprise: Schema.NullOr(Schema.Struct({ id: Schema.String })),
  is_enterprise_install: Schema.Boolean,
});

type SlackAccess = typeof AccessSchema.Type;

const AuthTestSchema = Schema.Struct({ bot_id: Schema.String });

export class SlackInstallFailure extends Data.TaggedError("SlackInstallFailure")<{
  readonly method: SlackMethod;
  readonly answered: boolean;
  readonly code?: string;
}> {
  override get message(): string {
    return `Slack ${this.answered ? "refused" : "did not answer"} ${this.method}${this.code === undefined ? "" : `: ${this.code}`}`;
  }
}

function codeOf(error: string | undefined): string | undefined {
  return error !== undefined && SLACK_CODE_PATTERN.test(error) ? error : undefined;
}

type SlackClientCredentials = Pick<SlackAppSettings, "clientId" | "clientSecret">;

type CallAuth = (
  request: HttpClientRequest.HttpClientRequest,
) => HttpClientRequest.HttpClientRequest;

const CALL_AUTH = {
  client: (settings: SlackClientCredentials): CallAuth =>
    HttpClientRequest.basicAuth(settings.clientId, Redacted.value(settings.clientSecret)),
  bot: (token: Redacted.Redacted<string>): CallAuth =>
    HttpClientRequest.bearerToken(Redacted.value(token)),
} as const;

function slackCall<A>(
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  schema: Schema.Codec<A, unknown>,
  auth: CallAuth,
): Effect.Effect<A, SlackInstallFailure, HttpClient.HttpClient> {
  const refused = (code?: string) =>
    new SlackInstallFailure({
      method,
      answered: true,
      ...(code === undefined ? undefined : { code }),
    });

  const request = HttpClientRequest.post(`${SLACK_ORIGIN}/api/${method}`).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bodyUrlParams(args),
    auth,
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const body = yield* client.execute(request).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)),
      Effect.scoped,
      Effect.mapError(() => new SlackInstallFailure({ method, answered: false })),
    );

    const said = yield* Schema.decodeUnknownEffect(AnswerSchema)(body).pipe(
      Effect.mapError(() => refused()),
    );

    if (!said.ok) return yield* Effect.fail(refused(codeOf(said.error)));

    return yield* Schema.decodeUnknownEffect(schema)(body).pipe(Effect.mapError(() => refused()));
  });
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

export const landedOnSlackError = Effect.fn("web/slackInstallError")(function* (error: string) {
  if (error === SLACK_ACCESS_DENIED) return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  yield* Effect.logWarning(
    "Slack returned an install with an error",
    codeOf(error) ?? "unreadable",
  );

  return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
});

function exchangeCode(settings: SlackClientCredentials, code: string, redirectUri: string) {
  return slackCall(
    SLACK_METHOD.OAUTH_V2_ACCESS,
    { code, redirect_uri: redirectUri },
    AccessSchema,
    CALL_AUTH.client(settings),
  );
}

const keepInstall = Effect.fn("web/slackKeepInstall")(function* (
  userId: string,
  organizationId: string,
  access: SlackAccess,
  team: { readonly id: string; readonly name: string },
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
        userId,
      });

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
  readonly team: { readonly id: string; readonly name: string };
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
  const bot = yield* slackCall(SLACK_METHOD.AUTH_TEST, {}, AuthTestSchema, CALL_AUTH.bot(token));

  return Option.some({ access, team: access.team, botId: bot.bot_id });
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

  const intent = yield* hostedStoreOrUnavailable(
    spendIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK, state),
  );

  if (Option.isNone(intent)) return INTEGRATION_LANDING_STATUS.EXPIRED;
  const { userId, organizationId } = intent.value;
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, organizationId));

  if (
    Option.isNone(workspace) ||
    !managesWorkspace(workspace.value) ||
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

  const granted = yield* Effect.result(
    grantedLanding(settings.success, userId, organizationId, code, redirectUri),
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
