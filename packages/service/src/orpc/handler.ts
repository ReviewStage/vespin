/**
 * handler.ts -- the hosted router behind oRPC's `OpenAPIHandler`, answering in the hosted vocabulary's bytes.
 *
 * Beside the encoder (`errors.ts`), three answers the handler alone would
 * give differently are made here: a success carries `cache-control: private,
 * no-store`, as `hostedJsonResponse` sets it, unless its procedure set a
 * `cache-control` of its own through the context's `resHeaders` (the admin
 * gate's `no-store`, on its refusals too), and a refusal does not; a request
 * the router does not match is the hosted vocabulary's own 426, an update
 * needed, where the path is one a renamed procedure was served at
 * (`RETIRED_TASK_PATHS`), which only an older client asks; its 405 when the
 * path is a procedure's under another method; and its 404 otherwise, as
 * `hostedNotFoundRoute` answers them, where the handler would answer it
 * unmatched; and a defect is a bare 500 with no body, as the platform's web
 * handler answers one, where oRPC would describe it.
 *
 * Every answer, a refusal and an unmatched path's among them, is also marked
 * as this origin's alone (`SAME_ORIGIN_ANSWER`). A matched answer, a
 * refusal's among them, that leaves soon after its request carries the
 * cookies Better Auth answered the request's browser session read with, and
 * is then never kept by a shared cache (`auth/session-cookies.ts`).
 *
 * Every body is counted once, as it is read, against the matched
 * procedure's own cap (`bodyCap` in `@repo/features/contract`), or the
 * platform's ceiling for a procedure that names none: a `content-length`
 * past the cap is refused before anything is read, and a body that states
 * none, or understates it, is refused the moment the bytes read pass the
 * cap, before any of it is parsed. Either way the refusal is the hosted
 * vocabulary's `request-too-large`.
 */

import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIMatcher } from "@orpc/openapi/standard";
import { ORPCError, type Router } from "@orpc/server";
import { ResponseHeadersHandlerPlugin } from "@orpc/server/plugins";
import type { StandardHandlerInterceptor } from "@orpc/server/standard";
import { IDEMPOTENCY_KEY } from "@repo/features";
import {
  CLIENT_PLATFORM,
  type PresentedClient,
  presentedClient,
} from "@repo/features/client-identity";
import { getBodyCap, type HostedContract, RETIRED_TASK_PATHS } from "@repo/features/contract";
import { HOST_WIRE, hostVersionMeets, readHostVersion } from "@repo/features/host-wire";
import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
import { HTTP_METHOD } from "@repo/wire";
import { Context } from "effect";
import { answeredWithSessionCookies, SessionCookies } from "../auth/session-cookies.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL, type HostedRefusal, hostUpgradeNeeded } from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import type { HostedContext } from "./base.js";
import { encodeHostedError, HOSTED_ERROR_STATUS, hostedRefusalWrap } from "./errors.js";

/** A hosted router, whatever its contract: every procedure taking the hosted context. */
export type HostedRouter = Router<HostedContext>;

/** One request answered, with the web runtime's services it runs on. */
export type HostedFetch = (
  request: Request,
  services: Context.Context<WebServices>,
) => Promise<Response>;

const CACHE_CONTROL = "cache-control";
const HOSTED_CACHE_CONTROL = "private, no-store";

/**
 * The headers every answer carries: its type is never sniffed for another,
 * and no other site's page may load it as a resource (an `<img>` or a
 * `<script>` naming an `/api/` path), since a browser would send the session
 * cookie of whoever is looking with it (`auth/bearer.ts`'s
 * `resolveHostedUserId`). Every reader is same-origin: the web app's tab and
 * the site's pages `fetch` this origin, and the Mac's host calls from its
 * main process with its bearer.
 */
const SAME_ORIGIN_ANSWER = {
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
} as const;

/**
 * The most any request's body may carry, in bytes: Vercel's own limit on a
 * function's request body (4.5 MB), which no hosted request passes anyway,
 * and above the largest cap any hosted endpoint holds (a member's message on
 * an inbox thread, about 4.42 MB, which carries a form's values with its
 * files).
 */
export const HOSTED_BODY_CEILING_BYTES = FUNCTION_BODY_LIMIT_BYTES;

/**
 * The oldest hosted API version the service still serves
 * (`HOSTED_API_VERSION`, which every build sends): a build that names a
 * lower one is refused every procedure as needing an update, the refusal a
 * host daemon below its own floor gets. Moved up when the wire changes in
 * a way a build before the move cannot read. A request that names no
 * version is refused the same, as a build from before the headers
 * (`servedUnnamed` names what is not).
 */
const HOSTED_API_FLOOR = 11;

/**
 * The oldest desktop build served, whatever API version it sends: v0.45.0
 * sends the floor's but predates the tolerant readers (#11563), so a value
 * a closed set gains drops its rows or fails its reads there. A keyed write
 * from below it is answered a bare 503 rather than the floor's 426, because
 * v0.45.0 takes back a write any 4xx refuses, queued offline edits with it.
 */
const DESKTOP_BUILD_FLOOR = "0.46.0";

const HTTP_METHOD_HEAD = "HEAD";

/** The resource a host daemon calls, naming itself by its own version (`HOST_WIRE.VERSION_HEADER`) rather than as a client. */
const DEVICE_AGENTS: keyof HostedContract = "deviceAgents";

/** The resource and procedure of a page's frame, which a browser navigates an `<iframe>` to. */
const TASK_FILES: keyof HostedContract = "taskFiles";
const PAGE_FRAME: keyof HostedContract["taskFiles"] = "pageFrame";

/** oRPC's own code for a body past its cap, which the encoder answers as the hosted vocabulary's `request-too-large` (`errors.ts`). */
const ORPC_PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE";

/** The most bytes a request's body may still carry: the ceiling until its procedure is matched, then that procedure's cap. */
interface BodyAllowance {
  cap: number;
}

/** The allowance each counted request is read against, by the request the procedures are handed. */
const BODY_ALLOWANCES = new WeakMap<Request, BodyAllowance>();

/**
 * The request with its body counted as it is read, against an allowance
 * that starts at the ceiling and is narrowed to the matched procedure's cap
 * (`bodyCapInterceptor`) before oRPC reads a byte: past it, the stream fails
 * with the too-large error, which oRPC answers as itself rather than as a
 * malformed body. A request with no body is passed on as it is.
 */
function counted(request: Request): Request {
  if (request.body === null) return request;
  const allowance: BodyAllowance = { cap: HOSTED_BODY_CEILING_BYTES };
  let read = 0;

  const body = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.byteLength;

        if (read > allowance.cap) {
          controller.error(new ORPCError(ORPC_PAYLOAD_TOO_LARGE));

          return;
        }

        controller.enqueue(chunk);
      },
    }),
  );

  const init = {
    method: request.method,
    headers: request.headers,
    body,
    signal: request.signal,
    duplex: "half",
  };

  // SAFETY: a streamed request body is sent half-duplex, which the DOM's RequestInit does not name.
  const countedRequest = new Request(request.url, init as RequestInit);
  BODY_ALLOWANCES.set(countedRequest, allowance);

  return countedRequest;
}

/**
 * Holds the matched procedure's body to its own cap, read from its meta
 * once routing has found it and before its input is decoded: a stated
 * length past the cap is refused at once, and the count `counted` keeps
 * refuses the rest.
 */
const bodyCapInterceptor: StandardHandlerInterceptor<HostedContext> = ({
  next,
  procedure,
  context,
}) => {
  const cap = Math.min(
    getBodyCap(procedure) ?? HOSTED_BODY_CEILING_BYTES,
    HOSTED_BODY_CEILING_BYTES,
  );

  const stated = Number(context.request.headers.get("content-length") ?? 0);

  if (stated > cap) throw new ORPCError(ORPC_PAYLOAD_TOO_LARGE);
  const allowance = BODY_ALLOWANCES.get(context.request);

  if (allowance !== undefined) allowance.cap = cap;

  return next();
};

/**
 * Whether a procedure, by its path, serves a request that names no client
 * (`presentedClient`): a host daemon's call to the device agents, which
 * names the daemon by its own version header, whose floor `base.ts` holds,
 * and a page's frame, which a browser loads as an `<iframe>`'s address and
 * so carries no header of ours, and which the session holds. Every other
 * procedure refuses one as a build from before the headers.
 */
function servedUnnamed(path: readonly string[], request: Request): boolean {
  const [resource, procedure] = path;

  if (resource === DEVICE_AGENTS) return request.headers.has(HOST_WIRE.VERSION_HEADER);

  return resource === TASK_FILES && procedure === PAGE_FRAME;
}

/**
 * Whether a client is a desktop build below `DESKTOP_BUILD_FLOOR`. A build
 * whose version does not read as `MAJOR.MINOR.PATCH`, a development
 * build's, never is.
 */
function belowDesktopBuildFloor(client: PresentedClient): boolean {
  return (
    client.platform === CLIENT_PLATFORM.DESKTOP &&
    readHostVersion(client.version) !== undefined &&
    !hostVersionMeets(client.version, DESKTOP_BUILD_FLOOR)
  );
}

/** The methods a procedure may be declared under, which an unmatched request is checked against for a 405. */
const PROCEDURE_METHODS: readonly string[] = Object.values(HTTP_METHOD);

/** A URL's path as the matcher takes it, which every parsed URL's path is. */
function isHttpPath(pathname: string): pathname is `/${string}` {
  return pathname.startsWith("/");
}

/** A refusal as a route group answers it (`hostedRefusing`): the status, the JSON body, and no body for a HEAD. */
function refusalResponse(request: Request, status: number, refusal: HostedRefusal): Response {
  if (request.method === HTTP_METHOD_HEAD) {
    return new Response(null, { status, headers: { "content-type": "application/json" } });
  }

  return Response.json(refusal, { status });
}

/** The matched answer, its headers settled as the hosted routes set them. */
function settled(response: Response): Response {
  if (response.status === HOSTED_HTTP_STATUS.INTERNAL_ERROR) {
    return new Response(null, { status: HOSTED_HTTP_STATUS.INTERNAL_ERROR });
  }

  if (response.status < HOSTED_HTTP_STATUS.BAD_REQUEST && !response.headers.has(CACHE_CONTROL)) {
    response.headers.set(CACHE_CONTROL, HOSTED_CACHE_CONTROL);
  }

  return response;
}

/** An answer marked as this origin's alone (`SAME_ORIGIN_ANSWER`). */
function sameOriginOnly(response: Response): Response {
  for (const [name, value] of Object.entries(SAME_ORIGIN_ANSWER)) {
    response.headers.set(name, value);
  }

  return response;
}

/** The handler over the router, and the one fetch every migrated route answers through. */
export function hostedFetch(router: HostedRouter): HostedFetch {
  const handler = new OpenAPIHandler<HostedContext>(router, {
    errorStatusMap: HOSTED_ERROR_STATUS,
    customErrorResponseBodyEncoder: encodeHostedError,
    interceptors: [bodyCapInterceptor],
    plugins: [new ResponseHeadersHandlerPlugin()],
  });

  const matcher = new OpenAPIMatcher(router);

  const servedUnderAnotherMethod = async (request: Request): Promise<boolean> => {
    const { pathname } = new URL(request.url);

    if (!isHttpPath(pathname)) return false;

    for (const method of PROCEDURE_METHODS) {
      if (method === request.method) continue;

      if ((await matcher.match(method, pathname, undefined)) !== undefined) return true;
    }

    return false;
  };

  // Note that a request that names no client is refused only where it names a procedure, so a path the router does not serve stays its 404 or 405.
  const refusedUnnamed = async (request: Request): Promise<boolean> => {
    const { pathname } = new URL(request.url);

    if (!isHttpPath(pathname)) return false;
    const found = await matcher.match(request.method, pathname, undefined);

    return found !== undefined && !servedUnnamed(found.path, request);
  };

  return async (incoming, services) => {
    const request = counted(incoming);
    const client = presentedClient(request.headers);

    if (
      client === undefined ? await refusedUnnamed(request) : client.apiVersion < HOSTED_API_FLOOR
    ) {
      return sameOriginOnly(
        refusalResponse(
          request,
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
          hostUpgradeNeeded(String(HOSTED_API_FLOOR)),
        ),
      );
    }

    if (client !== undefined && belowDesktopBuildFloor(client)) {
      return sameOriginOnly(
        request.headers.has(IDEMPOTENCY_KEY.HEADER)
          ? new Response(null, { status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE })
          : refusalResponse(
              request,
              HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
              hostUpgradeNeeded(DESKTOP_BUILD_FLOOR),
            ),
      );
    }

    // Note that each request has its own place for the cookies its session read answers with (`auth/session-cookies.ts`).
    const kept: string[] = [];
    const asked = Context.add(services, SessionCookies, { kept });

    const { matched, response } = await handler.handle(request, {
      context: { "effect/context": asked, "effect/wrap": hostedRefusalWrap(asked), request },
    });

    if (matched) return sameOriginOnly(answeredWithSessionCookies(settled(response), kept));

    const { pathname } = new URL(request.url);

    if (RETIRED_TASK_PATHS.some((retired) => retired.test(pathname))) {
      return sameOriginOnly(
        refusalResponse(
          request,
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
          HOSTED_REFUSAL.HOST_UPGRADE_NEEDED,
        ),
      );
    }

    return sameOriginOnly(
      (await servedUnderAnotherMethod(request))
        ? refusalResponse(
            request,
            HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
            HOSTED_REFUSAL.METHOD_NOT_ALLOWED,
          )
        : refusalResponse(request, HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_REFUSAL.NOT_FOUND),
    );
  };
}
