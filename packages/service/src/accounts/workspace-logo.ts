import type { DatabaseServices } from "@repo/database/core/query";
import {
  readVersionedWorkspacePhoto,
  readWorkspaceMark,
} from "@repo/database/models/workspace-store";
import { Effect, Layer, Option, type Scope } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_BYTES_HEADERS,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

export const WORKSPACE_LOGO_ROUTE = {
  PATH: "/api/workspaces/logo",
  QUERY: { WORKSPACE: "workspace", VERSION: "version" },
} as const;

const HTTP_METHOD_GET = "GET";

const LOGO_HEADERS = {
  ...HOSTED_BYTES_HEADERS,
  "cache-control": "public, max-age=86400",
  "cross-origin-resource-policy": "cross-origin",
} as const;

function logoUrl(origin: string, workspaceId: string, photoVersion: string): string {
  const url = new URL(WORKSPACE_LOGO_ROUTE.PATH, origin);
  url.searchParams.set(WORKSPACE_LOGO_ROUTE.QUERY.WORKSPACE, workspaceId);
  url.searchParams.set(WORKSPACE_LOGO_ROUTE.QUERY.VERSION, photoVersion);

  return url.href;
}

function soleParam(params: URLSearchParams, name: string): string | undefined {
  const [only, ...others] = params.getAll(name);

  return others.length > 0 || only === "" ? undefined : only;
}

export const workspaceMarkUrl = Effect.fn("web/workspaceMarkUrl")(function* (
  origin: string,
  workspaceId: string,
) {
  const mark = yield* readWorkspaceMark(workspaceId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none()),
  );

  if (Option.isNone(mark)) return undefined;
  const { photoVersion, pictureUrl } = mark.value;

  return photoVersion === undefined ? pictureUrl : logoUrl(origin, workspaceId, photoVersion);
});

const logoEndpoint = Effect.fn("web/workspaceLogoEndpoint")(function* (): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  HttpServerRequest.HttpServerRequest | DatabaseServices | Scope.Scope
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD_GET) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const params = new URL(request.url).searchParams;
  const workspaceId = soleParam(params, WORKSPACE_LOGO_ROUTE.QUERY.WORKSPACE);
  const photoVersion = soleParam(params, WORKSPACE_LOGO_ROUTE.QUERY.VERSION);

  if (workspaceId === undefined || photoVersion === undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const photo = yield* hostedStoreOrUnavailable(
    readVersionedWorkspacePhoto(workspaceId, photoVersion),
  );

  if (Option.isNone(photo)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return HttpServerResponse.uint8Array(photo.value.bytes, {
    status: HOSTED_HTTP_STATUS.OK,
    contentType: photo.value.contentType,
    headers: LOGO_HEADERS,
  });
});

export function workspaceLogoApp(): WebRoutes<DatabaseServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, WORKSPACE_LOGO_ROUTE.PATH, hostedRefusing(logoEndpoint())),
    hostedNotFoundRoute,
  );
}
