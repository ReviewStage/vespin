/**
 * custom-mcp-app.ts -- the routes a member's browser takes through an OAuth sign-in to one of their own MCP servers: its begin step, and the callback its authorization server returns it to.
 *
 * Both go only as far as the member who began the sign-in, signed in to us
 * in this very browser (`signedInAs`), so a sign-in address forwarded to
 * anyone else completes nothing: it cannot put their grant on the sender's
 * server. The begin step sends a browser signed in to no one through the
 * sign-in page first and back to itself (`@repo/features/preview-sign-in`),
 * so a member whose browser has no session with us yet signs in once and
 * goes on; one signed in as someone else lands as not permitted. The
 * callback asks again, since a forwarded authorization address skips the
 * begin step.
 *
 * Whatever came back, the browser lands on the integrations' landing page
 * with one word of how the sign-in settled (`custom-mcp-servers.ts`), and
 * nothing it carried is drawn there.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { readCustomMcpSignIn } from "@repo/database/models/custom-mcp-server-store";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { CUSTOM_MCP_CALLBACK_QUERY } from "@repo/features/custom-mcp-wire";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { PREVIEW_SIGN_IN } from "@repo/features/preview-sign-in";
import { Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { type InstallCallbackSeams, signedInAs } from "../auth/install-initiator.js";
import type { HostedEnvironment } from "../environment.js";
import { hostedNotFoundRoute } from "../http/http-effect.js";
import { hostedKeyRing } from "../orpc/base.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  CUSTOM_MCP_BEGIN_TO,
  customMcpBeginTarget,
  settleCustomMcpSignIn,
} from "./custom-mcp-servers.js";
import { onPublicFetch } from "./public-fetch.js";

const SEE_OTHER = 303;

const SIGN_IN_PAGE = "/sign-in";

function landed(status: IntegrationLandingStatus): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.redirect(integrationLandingPath(undefined, status), {
    status: SEE_OTHER,
  });
}

/** The account this browser is signed in to us as, where it is the one that began the sign-in carrying the state; none otherwise. */
const browserAccountOf = (seams: InstallCallbackSeams, request: Request, state: string | null) =>
  Effect.gen(function* () {
    if (state === null) return undefined;
    const row = yield* readCustomMcpSignIn(state);

    if (row === undefined) return undefined;

    return Option.getOrUndefined(yield* signedInAs(seams, request, row.userId));
  });

const beginEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* Effect.orDie(
      Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
    );

    const address = new URL(request.url);
    const state = address.searchParams.get(CUSTOM_MCP_CALLBACK_QUERY.STATE);
    const ring = yield* hostedKeyRing;
    const browserAccount = yield* browserAccountOf(seams, request, state);
    const target = yield* customMcpBeginTarget(ring, state, browserAccount);

    switch (target.to) {
      case CUSTOM_MCP_BEGIN_TO.AUTHORIZATION:
        return HttpServerResponse.redirect(target.url, { status: SEE_OTHER });
      case CUSTOM_MCP_BEGIN_TO.SIGN_IN: {
        const here = `${address.pathname}${address.search}`;
        const query = new URLSearchParams({ [PREVIEW_SIGN_IN.RETURN_PARAM]: here });

        return HttpServerResponse.redirect(`${SIGN_IN_PAGE}?${query}`, { status: SEE_OTHER });
      }

      case CUSTOM_MCP_BEGIN_TO.LANDING:
        return landed(target.status);
    }
  }).pipe(Effect.catch(() => Effect.succeed(landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE))));

const callbackEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* Effect.orDie(
      Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
    );

    const query = new URL(request.url).searchParams;
    const state = query.get(CUSTOM_MCP_CALLBACK_QUERY.STATE);
    const ring = yield* hostedKeyRing;

    const status = yield* onPublicFetch(
      settleCustomMcpSignIn(ring, {
        browserAccount: yield* browserAccountOf(seams, request, state),
        state,
        code: query.get(CUSTOM_MCP_CALLBACK_QUERY.CODE),
        issuer: query.get(CUSTOM_MCP_CALLBACK_QUERY.ISSUER),
        error: query.get(CUSTOM_MCP_CALLBACK_QUERY.ERROR),
      }),
    );

    return landed(status);
  }).pipe(Effect.catch(() => Effect.succeed(landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE))));

/** The routes: the sign-in's begin step and its return, and the hosted vocabulary's own refusal for any other path. */
export function customMcpApp(
  seams: InstallCallbackSeams,
): WebRoutes<DatabaseServices | HostedEnvironment> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN,
      beginEndpoint(seams),
    ),
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_CONNECTED,
      callbackEndpoint(seams),
    ),
    hostedNotFoundRoute,
  );
}
