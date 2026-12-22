import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { recordGitHubApprovalRequest } from "@repo/database/models/github-approval-request-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { setWorkspaceAppRepositoryChecked } from "@repo/database/models/workspace-unchecked-app-repository-store";
import {
  GITHUB_INSTALL_STATUS,
  type GitHubInstallStatus,
  githubInstallLandingPath,
  HOSTED_SERVICE_PATH,
} from "@repo/features";
import { byLastPushed } from "@repo/features/github-repositories-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { generateRandomString } from "better-auth/crypto";
import { DateTime, Effect, Layer, Option } from "effect";
import { type HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { workspaceMacSeedsWarmed } from "../agents/host-workspace-seed.js";
import {
  type InstallCallbackSeams,
  type RefusedLanding,
  refusedInitiatorLanding,
  signedInAs,
} from "../auth/install-initiator.js";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import { hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  GitHubApp,
  type GitHubAuthorizeReturn,
  type GitHubReadFailure,
  type GitHubWorkspaceReadFailure,
} from "./github-app.js";
import {
  type ConnectedInstallation,
  installationsOfWorkspace,
  LINK_OUTCOME,
  linkInstallationAs,
  recordConnectAuthorization,
  spendConnectIntent,
} from "./github-installations.js";
import { logGitHubReadFailure, logWorkspaceReadFailure } from "./github-refusal.js";

const SETUP_QUERY = {
  INSTALLATION_ID: "installation_id",
  SETUP_ACTION: "setup_action",
  STATE: "state",
} as const;

const AUTHORIZED_QUERY = {
  CODE: "code",
  STATE: "state",
} as const;

const SETUP_ACTION = {
  INSTALL: "install",
  UPDATE: "update",
  REQUEST: "request",
} as const;

const REFUSED_LANDING = {
  notPermitted: GITHUB_INSTALL_STATUS.NOT_PERMITTED,
  expired: GITHUB_INSTALL_STATUS.EXPIRED,
} as const satisfies RefusedLanding<GitHubInstallStatus>;

const HTTP_STATUS = { SEE_OTHER: 303 } as const;

const INSTALLATION_ID = /^\d{1,15}$/u;

const CODE_VERIFIER_LENGTH = 128;

function landing(status: GitHubInstallStatus): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.redirect(githubInstallLandingPath(status), {
    status: HTTP_STATUS.SEE_OTHER,
  });
}

const installEndpoint = Effect.gen(function* () {
  const app = yield* GitHubApp;

  return yield* app.installUrl.pipe(
    Effect.map((url) => HttpServerResponse.redirect(url)),
    Effect.catch((failure) =>
      Effect.as(logGitHubReadFailure(failure), landing(GITHUB_INSTALL_STATUS.UNAVAILABLE)),
    ),
  );
});

const confirmInstallation = /* @__PURE__ */ Effect.fn("web/confirmInstallation")(function* (
  installationId: string | undefined,
  action: string | undefined,
): Effect.fn.Return<GitHubInstallStatus, GitHubReadFailure, GitHubApp | HttpClient.HttpClient> {
  if (action === SETUP_ACTION.REQUEST) return GITHUB_INSTALL_STATUS.REQUESTED;

  if (installationId === undefined || !INSTALLATION_ID.test(installationId)) {
    return GITHUB_INSTALL_STATUS.NOT_FOUND;
  }

  const app = yield* GitHubApp;
  const installation = yield* app.installation(Number(installationId));

  if (Option.isNone(installation)) return GITHUB_INSTALL_STATUS.NOT_FOUND;

  return action === SETUP_ACTION.UPDATE
    ? GITHUB_INSTALL_STATUS.UPDATED
    : GITHUB_INSTALL_STATUS.INSTALLED;
});

const requestApproval = /* @__PURE__ */ Effect.fn("web/requestApproval")(function* (
  seams: InstallCallbackSeams,
  request: Request,
  state: string,
): Effect.fn.Return<GitHubInstallStatus, StoreFailure, DatabaseServices> {
  const intent = yield* spendConnectIntent(state);

  if (Option.isNone(intent)) return GITHUB_INSTALL_STATUS.EXPIRED;
  const { userId, organizationId } = intent.value;
  const now = yield* DateTime.nowAsDate;
  const recorded = yield* recordGitHubApprovalRequest(userId, organizationId, now);

  return recorded
    ? GITHUB_INSTALL_STATUS.REQUESTED
    : yield* refusedInitiatorLanding(seams, request, userId, REFUSED_LANDING);
});

const authorizeConnect = /* @__PURE__ */ Effect.fn("web/authorizeConnect")(function* (
  state: string,
  installationId: string | undefined,
  callback: string,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  GitHubWorkspaceReadFailure,
  GitHubApp | DatabaseServices
> {
  if (installationId === undefined || !INSTALLATION_ID.test(installationId)) {
    return landing(GITHUB_INSTALL_STATUS.NOT_FOUND);
  }

  const codeVerifier = generateRandomString(CODE_VERIFIER_LENGTH);
  const recorded = yield* recordConnectAuthorization(state, Number(installationId), codeVerifier);

  if (!recorded) return landing(GITHUB_INSTALL_STATUS.EXPIRED);
  const app = yield* GitHubApp;
  const url = yield* app.authorizeUrl({ redirectUri: callback, state, codeVerifier });

  return HttpServerResponse.redirect(url, { status: HTTP_STATUS.SEE_OTHER });
});

const authorizedInstallation = /* @__PURE__ */ Effect.fn("web/authorizedInstallation")(function* (
  installationId: number,
  returned: GitHubAuthorizeReturn,
  installer: Option.Option<string>,
): Effect.fn.Return<
  Option.Option<ConnectedInstallation>,
  GitHubWorkspaceReadFailure,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const app = yield* GitHubApp;
  const installations = yield* app.authorizedInstallations(returned, installer);

  const reached = Option.getOrElse(installations, () => []).find(
    (installation) => installation.id === installationId,
  );

  if (reached === undefined) return Option.none();
  const { accountId, accountLogin, accountType, suspended } = reached;

  if (accountId === undefined || accountLogin === undefined || accountType === undefined) {
    return Option.none();
  }

  return Option.some({ installationId, accountId, accountLogin, accountType, suspended });
});

const checkNewestOnly = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const app = yield* GitHubApp;
    const listed = yield* app.workspaceListing(organizationId);

    if (Option.isNone(listed)) return;
    const [, ...older] = [...listed.value.repositories].sort(byLastPushed);
    const now = yield* DateTime.nowAsDate;

    yield* Effect.forEach(
      older,
      (one) => setWorkspaceAppRepositoryChecked(userId, organizationId, one.fullName, false, now),
      { discard: true },
    );
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning("A first install's repositories stayed all checked.", failure),
    ),
  );

const connectInstallation = /* @__PURE__ */ Effect.fn("web/connectInstallation")(function* (
  seams: InstallCallbackSeams,
  request: Request,
  code: string | null,
  state: string | null,
  callback: string,
): Effect.fn.Return<
  GitHubInstallStatus,
  GitHubWorkspaceReadFailure,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  if (state === null) return GITHUB_INSTALL_STATUS.EXPIRED;
  const intent = yield* spendConnectIntent(state);

  if (Option.isNone(intent)) return GITHUB_INSTALL_STATUS.EXPIRED;
  const { userId, organizationId, installationId, codeVerifier } = intent.value;

  if (installationId === null || codeVerifier === null) return GITHUB_INSTALL_STATUS.EXPIRED;

  if (code === null) return GITHUB_INSTALL_STATUS.NOT_FOUND;
  const workspace = yield* workspaceOf(userId, organizationId);

  if (Option.isNone(workspace) || !managesWorkspace(workspace.value)) {
    return yield* refusedInitiatorLanding(seams, request, userId, REFUSED_LANDING);
  }

  const installer = yield* signedInAs(seams, request, userId);

  const installation = yield* authorizedInstallation(
    installationId,
    { code, codeVerifier, redirectUri: callback },
    installer,
  );

  if (Option.isNone(installation)) return GITHUB_INSTALL_STATUS.NOT_FOUND;
  const held = yield* installationsOfWorkspace(organizationId);
  const linked = yield* linkInstallationAs(userId, organizationId, installation.value);

  if (
    linked === LINK_OUTCOME.LINKED &&
    !held.some((each) => each.installationId === installationId)
  ) {
    if (held.length === 0) yield* checkNewestOnly(userId, organizationId);

    yield* recordServerEvent(
      SERVER_EVENT.GITHUB_APP_INSTALL,
      { userId, workspaceId: organizationId },
      {},
    );
  }

  if (linked === LINK_OUTCOME.ALREADY_CONNECTED) return GITHUB_INSTALL_STATUS.ALREADY_CONNECTED;

  if (linked === LINK_OUTCOME.NOT_PERMITTED) {
    return Option.isSome(installer) ? REFUSED_LANDING.notPermitted : REFUSED_LANDING.expired;
  }

  yield* workspaceMacSeedsWarmed(organizationId);

  return GITHUB_INSTALL_STATUS.CONNECTED;
});

function landedOnFailure(failure: GitHubWorkspaceReadFailure): Effect.Effect<GitHubInstallStatus> {
  return Effect.as(logWorkspaceReadFailure(failure), GITHUB_INSTALL_STATUS.UNAVAILABLE);
}

const requestQuery = Effect.gen(function* () {
  const incoming = yield* HttpServerRequest.HttpServerRequest;
  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const url = new URL(request.url);

  return {
    request,
    callback: new URL(HOSTED_SERVICE_PATH.GITHUB_INSTALLED_AUTHORIZED, url.origin).toString(),
    query: url.searchParams,
  };
});

const installedEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const { request, callback, query } = yield* requestQuery;
    const installationId = query.get(SETUP_QUERY.INSTALLATION_ID) ?? undefined;
    const action = query.get(SETUP_QUERY.SETUP_ACTION) ?? undefined;
    const state = query.get(SETUP_QUERY.STATE);

    if (state === null) {
      return landing(
        yield* Effect.catch(confirmInstallation(installationId, action), landedOnFailure),
      );
    }

    const answered =
      action === SETUP_ACTION.REQUEST
        ? Effect.map(requestApproval(seams, request, state), landing)
        : authorizeConnect(state, installationId, callback);

    return yield* answered.pipe(
      Effect.catch((failure) => Effect.map(landedOnFailure(failure), landing)),
    );
  });

const authorizedEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const { request, callback, query } = yield* requestQuery;

    const settled = connectInstallation(
      seams,
      request,
      query.get(AUTHORIZED_QUERY.CODE),
      query.get(AUTHORIZED_QUERY.STATE),
      callback,
    );

    return landing(yield* Effect.catch(settled, landedOnFailure));
  });

export function githubInstallApp(
  seams: InstallCallbackSeams,
): WebRoutes<GitHubApp | HttpClient.HttpClient | DatabaseServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, HOSTED_SERVICE_PATH.GITHUB_INSTALL, installEndpoint),
    HttpRouter.add(ANY_METHOD, HOSTED_SERVICE_PATH.GITHUB_INSTALLED, installedEndpoint(seams)),
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.GITHUB_INSTALLED_AUTHORIZED,
      authorizedEndpoint(seams),
    ),
    hostedNotFoundRoute,
  );
}
