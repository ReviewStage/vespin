import type { DatabaseServices } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import {
  openIntegrationInstallIntent,
  spendIntegrationInstallIntent,
} from "@repo/database/models/integration-installation-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { reachedSlackInstallation } from "@repo/database/models/slack-installation-store";
import {
  installSlackManagerApp,
  type SlackManagerApp,
} from "@repo/database/models/slack-manager-app-store";
import { wireUuidSchema } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { type HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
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
import { usableConfigToken } from "./slack-config-token.js";
import {
  grantedSlackBot,
  landedOnSlackError,
  SLACK_CALLBACK_QUERY,
  SLACK_GRANT_CODE,
  SlackInstallFailure,
  slackAuthorizeUrl,
  slackInstallFailureLanding,
} from "./slack-install-app.js";
import { setManagerAppIcon } from "./slack-manager-app-icon.js";
import { SLACK_MANAGER_BOT_SCOPES, slackManagerOAuthPath } from "./slack-manager-app-manifest.js";
import {
  type NamedManager,
  type ReachedManagerApp,
  readManagerApp,
} from "./slack-manager-app-reach.js";

const SLACK_MANAGER_OAUTH_ROUTE = "/api/slack/managers/oauth";

const SLACK_MANAGER_OAUTH_AGENT_QUERY = "id";

const SEE_OTHER = 303;

type CallbackServices = DatabaseServices | HttpClient.HttpClient | HostedEnvironment;

function managerRedirectUri(origin: string, agentId: string): string {
  return new URL(slackManagerOAuthPath(agentId), origin).toString();
}

export const slackManagerAuthorizeUrl = Effect.fn("web/slackManagerAuthorizeUrl")(function* (
  db: MemberDatabase,
  app: Pick<SlackManagerApp, "organizationId" | "agentId" | "clientId">,
  origin: string,
) {
  const state = yield* hostedStoreOrUnavailable(
    openIntegrationInstallIntent(db, INSTALL_INTENT_PROVIDER.SLACK_MANAGER, app.organizationId),
  );

  return slackAuthorizeUrl(
    app.clientId,
    SLACK_MANAGER_BOT_SCOPES,
    state,
    managerRedirectUri(origin, app.agentId),
  );
});

const refreshManagerIcon = Effect.fn("web/slackManagerRefreshIcon")(function* (
  ring: KeyRing,
  db: MemberDatabase,
  reached: ReachedManagerApp,
  origin: string,
) {
  const { agent, app } = reached;

  if (!agent.face) return;

  const token = yield* Effect.option(usableConfigToken(ring, db, app.organizationId));

  if (Option.isNone(token)) {
    yield* Effect.logWarning("A Manager's Slack app icon was not refreshed: no config token");

    return;
  }

  yield* setManagerAppIcon(token.value, app.appId, origin, agent.face);
});

const keepManagerBot = Effect.fn("web/slackManagerKeepBot")(function* (
  ring: KeyRing,
  db: MemberDatabase,
  reached: ReachedManagerApp,
  code: string,
  origin: string,
): Effect.fn.Return<
  IntegrationLandingStatus,
  SlackInstallFailure | HostedRefusal,
  CallbackServices
> {
  const { app } = reached;

  const granted = yield* grantedSlackBot(app, code, managerRedirectUri(origin, app.agentId));

  if (Option.isNone(granted)) return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  const { access, team, botId } = granted.value;

  const installation = yield* hostedStoreOrUnavailable(
    reachedSlackInstallation(db, app.organizationId),
  );

  if (Option.isNone(installation) || installation.value.teamId !== team.id) {
    yield* Effect.logWarning("Slack installed a Manager's app on another team, which is not kept");

    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const saved = yield* hostedStoreOrUnavailable(
    installSlackManagerApp(ring, {
      organizationId: app.organizationId,
      agentId: app.agentId,
      appId: access.app_id,
      botToken: Redacted.make(access.access_token),
      botUserId: access.bot_user_id,
      botId,
      scopes: access.scope.split(",").filter((scope) => scope.length > 0),
    }),
  );

  if (!saved) return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  yield* refreshManagerIcon(ring, db, reached, origin);

  return INTEGRATION_LANDING_STATUS.CONNECTED;
});

const callbackLanding = Effect.fn("web/slackManagerCallbackLanding")(function* (
  seams: InstallCallbackSeams,
  request: Request,
): Effect.fn.Return<IntegrationLandingStatus, HostedRefusal, CallbackServices> {
  const url = new URL(request.url);
  const query = url.searchParams;
  const state = query.get(SLACK_CALLBACK_QUERY.STATE);

  const agentId = readEither(wireUuidSchema)(
    unparsedWire(query.get(SLACK_MANAGER_OAUTH_AGENT_QUERY) ?? ""),
  );

  if (state === null || Result.isFailure(agentId)) return INTEGRATION_LANDING_STATUS.EXPIRED;

  const intent = yield* hostedStoreOrUnavailable(
    spendIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK_MANAGER, state),
  );

  if (Option.isNone(intent)) return INTEGRATION_LANDING_STATUS.EXPIRED;
  const { userId, organizationId } = intent.value;
  const named: NamedManager = { organizationId, agentId: agentId.success };
  const db = yield* memberDb(userId);
  const ring = yield* hostedKeyRing;
  const app = yield* readManagerApp(ring, db, named);

  if (Option.isNone(app) || Option.isNone(yield* signedInAs(seams, request, userId))) {
    return yield* refusedInitiatorLanding(seams, request, userId, INTEGRATION_REFUSED_LANDING);
  }

  const error = query.get(SLACK_CALLBACK_QUERY.ERROR);

  if (error !== null) return yield* landedOnSlackError(error);
  const code = query.get(SLACK_CALLBACK_QUERY.CODE);

  if (code === null || !SLACK_GRANT_CODE.test(code)) {
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const kept = yield* Effect.result(keepManagerBot(ring, db, app.value, code, url.origin));

  if (Result.isSuccess(kept)) return kept.success;
  const failure = kept.failure;

  if (!(failure instanceof SlackInstallFailure)) return yield* Effect.fail(failure);

  return yield* slackInstallFailureLanding(failure);
});

const callbackEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const web = yield* Effect.orDie(HttpServerRequest.toWeb(request));

    const status = yield* callbackLanding(seams, web).pipe(
      Effect.catch(() => Effect.succeed(INTEGRATION_LANDING_STATUS.UNAVAILABLE)),
    );

    return HttpServerResponse.redirect(integrationLandingPath(INTEGRATION_PROVIDER.SLACK, status), {
      status: SEE_OTHER,
    });
  });

export function slackManagerInstallApp(seams: InstallCallbackSeams): WebRoutes<CallbackServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, SLACK_MANAGER_OAUTH_ROUTE, callbackEndpoint(seams)),
    hostedNotFoundRoute,
  );
}
