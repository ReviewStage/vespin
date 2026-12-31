import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIMatcher } from "@orpc/openapi/standard";
import { type AnyProcedure, ORPCError, type Router } from "@orpc/server";
import { ResponseHeadersHandlerPlugin } from "@orpc/server/plugins";
import type { StandardHandlerInterceptor } from "@orpc/server/standard";
import { IDEMPOTENCY_KEY } from "@repo/features";
import {
  CLIENT_PLATFORM,
  HOSTED_API_VERSION,
  type PresentedClient,
  presentedClient,
} from "@repo/features/client-identity";
import { getBodyCap, type HostedContract, isNavigable } from "@repo/features/contract";
import { HOST_WIRE, hostVersionMeets } from "@repo/features/host-wire";
import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
import { HTTP_METHOD } from "@repo/wire";
import { isMutation } from "@repo/wire/operation";
import { Clock, Context, Effect, Metric, Option } from "effect";
import { answeredWithSessionCookies, SessionCookies } from "../auth/session-cookies.js";
import { HostedEnvironment } from "../environment.js";
import { recordServerEvent, SERVER_EVENT, utcDay } from "../events/server-events.js";
import { afterResponse } from "../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostUpgradeNeeded,
  type UserIdResolver,
} from "../http/http-effect.js";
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

const HOSTED_API_FLOOR = 36;

const KEEPS_REFUSED_WRITES_API_VERSION = 27;

const HEADERLESS_QUEUED_WRITES: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries({
    agents: ["start", "startFrom"],
    tasks: ["create"],
    messages: ["send", "chatSend", "chatEdit", "chatReact", "chatPin"],
    inbox: ["start"],
  } satisfies {
    readonly [Resource in keyof HostedContract]?: readonly (keyof HostedContract[Resource])[];
  }),
);

const HTTP_METHOD_HEAD = "HEAD";

const DEVICE_AGENTS: keyof HostedContract = "deviceAgents";

const PUSH_DEVICES: keyof HostedContract = "pushDevices";

const PUSH_UNREGISTER: keyof HostedContract["pushDevices"] = "unregister";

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

const MUTATIONS_ANSWERED = Metric.counter("app.mutation.answered", {
  description: "Mutations answered, by whether the request carried an idempotency key",
  incremental: true,
});

function countedApiVersion(client: PresentedClient | undefined): string {
  const served =
    client !== undefined &&
    client.apiVersion >= HOSTED_API_FLOOR &&
    client.apiVersion <= HOSTED_API_VERSION;

  return served ? String(client.apiVersion) : "other";
}

const mutationKeyInterceptor: StandardHandlerInterceptor<HostedContext> = async ({
  next,
  procedure,
  context,
}) => {
  const answered = await next();

  if (isMutation(procedure)) {
    const { headers } = context.request;
    const client = presentedClient(headers);

    Effect.runSyncWith(context["effect/context"])(
      Metric.update(
        Metric.withAttributes(MUTATIONS_ANSWERED, {
          keyed: String(headers.has(IDEMPOTENCY_KEY.HEADER)),
          client: client?.platform ?? "unnamed",
          api_version: countedApiVersion(client),
        }),
        1,
      ),
    );
  }

  return answered;
};

interface MatchedProcedure {
  readonly path: readonly string[];
  readonly procedure: AnyProcedure;
}

function servedUnnamed(found: MatchedProcedure, request: Request): boolean {
  const [resource = ""] = found.path;

  if (resource === DEVICE_AGENTS) return request.headers.has(HOST_WIRE.VERSION_HEADER);

  return isNavigable(found.procedure);
}

function servedBelowFloor(found: MatchedProcedure): boolean {
  const [resource = "", procedure = ""] = found.path;

  return resource === PUSH_DEVICES && procedure === PUSH_UNREGISTER;
}

function headerlessQueuedWrite(found: MatchedProcedure): boolean {
  const [resource = "", procedure = ""] = found.path;

  return HEADERLESS_QUEUED_WRITES.get(resource)?.includes(procedure) === true;
}

function iosFloorAbove(
  client: PresentedClient,
  services: Context.Context<WebServices>,
): string | undefined {
  if (client.platform !== CLIENT_PLATFORM.IOS) return undefined;
  const { minimumIosVersion } = Context.get(services, HostedEnvironment);

  return minimumIosVersion === undefined || hostVersionMeets(client.version, minimumIosVersion)
    ? undefined
    : minimumIosVersion;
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

function upgradeRequiredCounting(resolveUserId: UserIdResolver) {
  const countedOn = new Map<PresentedClient["platform"], Map<string, string>>();

  return (
    request: Request,
    client: PresentedClient,
    minimumVersion: string | undefined,
  ): Effect.Effect<void> =>
    afterResponse(
      SERVER_EVENT.CLIENT_UPGRADE_REQUIRED,
      Effect.gen(function* () {
        const caller = yield* resolveUserId(request);

        if (Option.isNone(caller)) return;
        const userId = caller.value;
        const today = utcDay(yield* Clock.currentTimeMillis);
        const accounts = countedOn.get(client.platform) ?? new Map<string, string>();

        if (accounts.get(userId) === today) return;
        countedOn.set(client.platform, accounts.set(userId, today));
        yield* recordServerEvent(
          SERVER_EVENT.CLIENT_UPGRADE_REQUIRED,
          { userId },
          {
            client: client.platform,
            api_version: client.apiVersion,
            minimum_api_version: HOSTED_API_FLOOR,
            ...(minimumVersion === undefined ? undefined : { minimum_version: minimumVersion }),
          },
          client.platform,
        );
      }),
    );
}

export function hostedFetch(router: HostedRouter, resolveUserId: UserIdResolver): HostedFetch {
  const upgradeRequiredCounted = upgradeRequiredCounting(resolveUserId);

  const handler = new OpenAPIHandler<HostedContext>(router, {
    errorStatusMap: HOSTED_ERROR_STATUS,
    customErrorResponseBodyEncoder: encodeHostedError,
    interceptors: [bodyCapInterceptor, mutationKeyInterceptor],
    plugins: [new ResponseHeadersHandlerPlugin()],
  });

  const matcher = new OpenAPIMatcher(router);

  const matchedIn = async (request: Request, method = request.method) => {
    const { pathname } = new URL(request.url);

    return isHttpPath(pathname) ? matcher.match(method, pathname, undefined) : undefined;
  };

  const servedUnderAnotherMethod = async (request: Request): Promise<boolean> => {
    for (const method of PROCEDURE_METHODS) {
      if (method === request.method) continue;

      if ((await matchedIn(request, method)) !== undefined) return true;
    }

    return false;
  };

  const refusedUnnamed = async (request: Request): Promise<boolean> => {
    const found = await matchedIn(request);

    return found !== undefined && !servedUnnamed(found, request);
  };

  const refusedBelowFloor = async (request: Request): Promise<boolean> => {
    const found = await matchedIn(request);

    return found === undefined || !servedBelowFloor(found);
  };

  const queuedWrite = async (request: Request): Promise<boolean> => {
    if (request.headers.has(IDEMPOTENCY_KEY.HEADER)) return true;
    const found = await matchedIn(request);

    return found !== undefined && headerlessQueuedWrite(found);
  };

  return async (incoming, services) => {
    const request = counted(incoming);
    const client = presentedClient(request.headers);
    const belowApiFloor = client !== undefined && client.apiVersion < HOSTED_API_FLOOR;

    const iosFloor =
      client === undefined || belowApiFloor ? undefined : iosFloorAbove(client, services);

    if (
      client === undefined
        ? await refusedUnnamed(request)
        : (belowApiFloor || iosFloor !== undefined) && (await refusedBelowFloor(request))
    ) {
      if (
        client !== undefined &&
        client.apiVersion < KEEPS_REFUSED_WRITES_API_VERSION &&
        (await queuedWrite(request))
      ) {
        return sameOriginOnly(
          new Response(null, { status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE }),
        );
      }

      if (client !== undefined) {
        await Effect.runPromiseWith(services)(upgradeRequiredCounted(request, client, iosFloor));
      }

      return sameOriginOnly(
        refusalResponse(
          request,
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
          hostUpgradeNeeded(iosFloor ?? String(HOSTED_API_FLOOR)),
        ),
      );
    }

    const kept: string[] = [];
    const asked = Context.add(services, SessionCookies, { kept });

    const { matched, response } = await handler.handle(request, {
      context: { "effect/context": asked, "effect/wrap": hostedRefusalWrap(asked), request },
    });

    if (matched) return sameOriginOnly(answeredWithSessionCookies(settled(response), kept));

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
