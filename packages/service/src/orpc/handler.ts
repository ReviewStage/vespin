import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIMatcher } from "@orpc/openapi/standard";
import { ORPCError, type Router } from "@orpc/server";
import { ResponseHeadersHandlerPlugin } from "@orpc/server/plugins";
import type { StandardHandlerInterceptor } from "@orpc/server/standard";
import { presentedClient } from "@repo/features/client-identity";
import { getBodyCap, type HostedContract, RETIRED_TASK_PATHS } from "@repo/features/contract";
import { HOST_WIRE } from "@repo/features/host-wire";
import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
import { HTTP_METHOD } from "@repo/wire";
import { Context } from "effect";
import { answeredWithSessionCookies, SessionCookies } from "../auth/session-cookies.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL, type HostedRefusal, hostUpgradeNeeded } from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import type { HostedContext } from "./base.js";
import { encodeHostedError, HOSTED_ERROR_STATUS, hostedRefusalWrap } from "./errors.js";

export type HostedRouter = Router<HostedContext>;

export type HostedFetch = (
  request: Request,
  services: Context.Context<WebServices>,
) => Promise<Response>;

const CACHE_CONTROL = "cache-control";
const HOSTED_CACHE_CONTROL = "private, no-store";

const SAME_ORIGIN_ANSWER = {
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
} as const;

const HOSTED_BODY_CEILING_BYTES = FUNCTION_BODY_LIMIT_BYTES;

const HOSTED_API_FLOOR = 11;

const HTTP_METHOD_HEAD = "HEAD";

const DEVICE_AGENTS: keyof HostedContract = "deviceAgents";

const TASK_FILES: keyof HostedContract = "taskFiles";
const PAGE_FRAME: keyof HostedContract["taskFiles"] = "pageFrame";
const AGENT_PAGES: keyof HostedContract = "agentPages";
const AGENT_PAGE_FRAME: keyof HostedContract["agentPages"] = "frame";

const RELEASED_UNNAMED: ReadonlyMap<string, ReadonlySet<string>> = new Map<
  keyof HostedContract,
  ReadonlySet<string>
>([
  [
    "account",
    new Set([
      "access",
      "preferences",
      "writePreferences",
    ] satisfies readonly (keyof HostedContract["account"])[]),
  ],
  ["events", new Set(["record"] satisfies readonly (keyof HostedContract["events"])[])],
  [
    "supportAccess",
    new Set(["grant", "revoke"] satisfies readonly (keyof HostedContract["supportAccess"])[]),
  ],
]);

const ORPC_PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE";

interface BodyAllowance {
  cap: number;
}

const BODY_ALLOWANCES = new WeakMap<Request, BodyAllowance>();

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

function servedUnnamed(path: readonly string[], request: Request): boolean {
  const [resource = "", procedure = ""] = path;

  if (resource === DEVICE_AGENTS) return request.headers.has(HOST_WIRE.VERSION_HEADER);

  return (
    (resource === TASK_FILES && procedure === PAGE_FRAME) ||
    (resource === AGENT_PAGES && procedure === AGENT_PAGE_FRAME) ||
    RELEASED_UNNAMED.get(resource)?.has(procedure) === true
  );
}

const PROCEDURE_METHODS: readonly string[] = Object.values(HTTP_METHOD);

function isHttpPath(pathname: string): pathname is `/${string}` {
  return pathname.startsWith("/");
}

function refusalResponse(request: Request, status: number, refusal: HostedRefusal): Response {
  if (request.method === HTTP_METHOD_HEAD) {
    return new Response(null, { status, headers: { "content-type": "application/json" } });
  }

  return Response.json(refusal, { status });
}

function settled(response: Response): Response {
  if (response.status === HOSTED_HTTP_STATUS.INTERNAL_ERROR) {
    return new Response(null, { status: HOSTED_HTTP_STATUS.INTERNAL_ERROR });
  }

  if (response.status < HOSTED_HTTP_STATUS.BAD_REQUEST && !response.headers.has(CACHE_CONTROL)) {
    response.headers.set(CACHE_CONTROL, HOSTED_CACHE_CONTROL);
  }

  return response;
}

function sameOriginOnly(response: Response): Response {
  for (const [name, value] of Object.entries(SAME_ORIGIN_ANSWER)) {
    response.headers.set(name, value);
  }

  return response;
}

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
