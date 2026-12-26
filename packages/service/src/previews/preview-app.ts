import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { agentIdOfTaskNumber } from "@repo/database/models/task-number-store";
import { AGENT_PORTS_WORDS } from "@repo/features/agent-ports-model";
import {
  AUTH_PAGE_MARK,
  AUTH_PAGE_TONE,
  type AuthPageDocument,
  authPageDocument,
} from "@repo/features/auth-page-document";
import { PREVIEW_SIGN_IN } from "@repo/features/preview-sign-in";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import type { SandboxError, SandboxRegistry } from "@repo/sandbox";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import {
  isRouteRefusal,
  type PortProxyRefused,
  portProxyHeaders,
  proxyRequest,
} from "../agents/sandbox-port-proxy.js";
import {
  AgentSandbox,
  type AgentSandboxService,
  PREVIEW_STANDING,
  type PreviewStanding,
  type PreviewUnready,
} from "../agents/terminal/agent-sandbox.js";
import {
  NOT_RUNNING_HEADER,
  PREVIEW_ORIGIN_HEADER,
  RELAYED_HEADER,
  STARTING_HEADER,
} from "../agents/terminal/preview-relay.js";
import { reachedAgentSession, sandboxOrUpstream } from "../agents/terminal/sandbox-reach.js";
import type { HostedEnvironment } from "../environment.js";
import { afterResponse } from "../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  HOSTED_REFUSAL_STATUS,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  resolvedAccount,
  type UserIdResolver,
} from "../http/http-effect.js";
import { PageLinks, type PageSandbox } from "../pages/page-links.js";
import { ANY_METHOD, ANY_PATH, type WebRoutes } from "../route.js";
import {
  cookiesBesidePreview,
  mintPreviewHandoff,
  mintPreviewSession,
  PREVIEW_LINK,
  PREVIEW_NAME_KIND,
  PREVIEW_TOKEN_LIFETIME,
  type PreviewMember,
  type PreviewName,
  previewCookieOf,
  previewLabel,
  previewNameOfHost,
  previewNameOfLabel,
  previewOrigin,
  previewReturnPath,
  readPreviewHandoff,
  readPreviewSession,
} from "./preview-links.js";
import type { PreviewUpstream } from "./preview-socket.js";

const SIGN_IN_PAGE = { PATH: "/sign-in", RETURN: PREVIEW_SIGN_IN.RETURN_PARAM } as const;

const DROPPED_REQUEST_HEADERS: ReadonlySet<string> = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "cookie",
]);

const DROPPED_RESPONSE_HEADERS: ReadonlySet<string> = new Set([
  RELAYED_HEADER,
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
]);

const NEVER_KEPT = { "Vercel-CDN-Cache-Control": "no-store" } as const;

const NOT_SIGNED_IN = "Sign in to view this preview.";
const NO_PREVIEW = `${AGENT_PORTS_WORDS.STOPPED}.`;
const WAKING = "Waking up the preview. This page reloads when it's ready.";
const DEV_SERVER_DOWN = "The preview's dev server isn't answering. This page reloads when it does.";

const PREVIEW_PAGE_CAUSE = {
  NO_SESSION: "the agent has no sandbox session",
  NOTHING_SHARED: "the sandbox shares no dev server",
  DEV_SERVER_DOWN: "the sandbox runs but its dev server isn't answering",
  REFUSED: "the preview was refused",
} as const;

type PreviewPageCause = (typeof PREVIEW_PAGE_CAUSE)[keyof typeof PREVIEW_PAGE_CAUSE];

const WAKING_POLL_SECONDS = 2;

function previewPage(
  page: Pick<AuthPageDocument, "title" | "description" | "action" | "head" | "end">,
) {
  return authPageDocument({
    ...page,
    mark: AUTH_PAGE_MARK.VESPIN,
    tone: AUTH_PAGE_TONE.NONE,
  });
}

const NO_PREVIEW_PAGE = previewPage({
  title: AGENT_PORTS_WORDS.STOPPED,
  description: "The dev server may have been stopped, or the agent may have been archived.",
});

function notThisAccount(signIn: string) {
  const page = previewPage({
    title: "This account can't open the preview",
    description:
      "A preview opens only to members of its agent's workspace who can see the agent's task. Sign in with an account that can.",
    action: { label: "Sign in with another account", href: signIn },
  });

  return HttpServerResponse.text(page, {
    status: HOSTED_HTTP_STATUS.NOT_FOUND,
    contentType: "text/html; charset=utf-8",
    headers: { ...NEVER_KEPT, "Cache-Control": "private, no-store" },
  });
}

function pollingPage(title: string, description: string) {
  return previewPage({
    title,
    description,
    head: '<noscript><meta http-equiv="refresh" content="5"></noscript>',
    end: `<script>(function poll(){fetch("${PREVIEW_LINK.STATUS_PATH}",{cache:"no-store",credentials:"same-origin"}).then(function(r){return r.ok?r.json():{ready:r.status>=400&&r.status<500}}).catch(function(){return {ready:false}}).then(function(s){if(s.ready)location.reload();else setTimeout(poll,${WAKING_POLL_SECONDS * 1000})})})()</script>`,
  });
}

const WAKING_PAGE = pollingPage("Waking up the preview", "This page reloads when it's ready.");

const DEV_SERVER_DOWN_PAGE = pollingPage(
  "The dev server isn't answering",
  "The preview's sandbox is running, but its dev server isn't answering yet. It may be restarting. This page reloads when it answers.",
);

const SHARE_CARD = {
  TITLE: `Preview on ${PRODUCT_NAME}`,
  DESCRIPTION: "An agent's running app, open to the members of its workspace who sign in.",
  IMAGE_PATH: "/og-card.png",
  IMAGE_WIDTH: 1200,
  IMAGE_HEIGHT: 630,
  IMAGE_ALT: `The ${PRODUCT_NAME} logo — a disc cut by a V, beside the name — on a near-black ground.`,
} as const;

function shareCardPage(app: string | undefined, signIn: URL): string {
  const image = new URL(SHARE_CARD.IMAGE_PATH, app).href;

  const tags = [
    ["name", "robots", "noindex"],
    ["name", "description", SHARE_CARD.DESCRIPTION],
    ["property", "og:type", "website"],
    ["property", "og:site_name", PRODUCT_NAME],
    ["property", "og:title", SHARE_CARD.TITLE],
    ["property", "og:description", SHARE_CARD.DESCRIPTION],
    ["property", "og:image", image],
    ["property", "og:image:width", String(SHARE_CARD.IMAGE_WIDTH)],
    ["property", "og:image:height", String(SHARE_CARD.IMAGE_HEIGHT)],
    ["property", "og:image:type", "image/png"],
    ["property", "og:image:alt", SHARE_CARD.IMAGE_ALT],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", SHARE_CARD.TITLE],
    ["name", "twitter:description", SHARE_CARD.DESCRIPTION],
    ["name", "twitter:image", image],
    ["name", "twitter:image:alt", SHARE_CARD.IMAGE_ALT],
  ] as const;

  return previewPage({
    title: SHARE_CARD.TITLE,
    description: NOT_SIGNED_IN,
    action: { label: "Sign in", href: signIn.href },
    head: tags
      .map(([kind, key, content]) => `<meta ${kind}="${key}" content="${content}">`)
      .join(""),
  });
}

const pageSandbox = Effect.gen(function* () {
  const { sandbox } = yield* PageLinks;

  if (sandbox === undefined) return yield* Effect.fail<HostedRefusal>(HOSTED_REFUSAL.NOT_FOUND);

  return sandbox;
});

const webRequest = Effect.gen(function* () {
  return yield* Effect.orDie(HttpServerRequest.toWeb(yield* HttpServerRequest.HttpServerRequest));
});

const previewAgentFor = (userId: string, name: PreviewName) =>
  name.kind === PREVIEW_NAME_KIND.AGENT
    ? Effect.succeed(Option.some(name.agentId))
    : hostedStoreOrUnavailable(
        Effect.flatMap(memberDb(userId), (db) =>
          agentIdOfTaskNumber(db, name.slug, name.number, name.agentHead),
        ),
      );

const namesTokenAgent = (name: PreviewName, member: PreviewMember) =>
  Effect.map(
    previewAgentFor(member.userId, name),
    (found) => Option.getOrUndefined(found) === member.agentId,
  );

const handedOff = (sandbox: PageSandbox, name: PreviewName, userId: string, returnPath: string) =>
  Effect.gen(function* () {
    const found = yield* previewAgentFor(userId, name);

    if (Option.isNone(found)) return yield* Effect.fail<HostedRefusal>(HOSTED_REFUSAL.NOT_FOUND);
    const agentId = found.value;
    yield* reachedAgentSession(yield* memberDb(userId), agentId);

    const token = mintPreviewHandoff(sandbox, { userId, agentId }, yield* Clock.currentTimeMillis);
    const target = new URL(PREVIEW_LINK.SESSION_PATH, previewOrigin(sandbox, name));
    target.searchParams.set(PREVIEW_LINK.QUERY.TOKEN, token);
    target.searchParams.set(PREVIEW_LINK.QUERY.RETURN, returnPath);

    return HttpServerResponse.redirect(target, { status: HOSTED_HTTP_STATUS.FOUND });
  });

export interface PreviewSignInSeams {
  readonly resolveUserId: UserIdResolver;
}

const signInEndpoint = (seams: PreviewSignInSeams) =>
  Effect.gen(function* () {
    const request = yield* webRequest;
    const sandbox = yield* pageSandbox;
    const address = new URL(request.url);
    const name = previewNameOfLabel(address.searchParams.get(PREVIEW_LINK.QUERY.PREVIEW) ?? "");

    if (name === undefined)
      return yield* Effect.fail<HostedRefusal>(HOSTED_REFUSAL.INVALID_REQUEST);
    const returnPath = previewReturnPath(address.searchParams.get(PREVIEW_LINK.QUERY.RETURN));
    const account = yield* resolvedAccount(seams.resolveUserId, request);
    const here = `${address.pathname}${address.search}`;
    const signIn = `${SIGN_IN_PAGE.PATH}?${new URLSearchParams({ [SIGN_IN_PAGE.RETURN]: here })}`;

    if (Option.isNone(account))
      return HttpServerResponse.redirect(signIn, { status: HOSTED_HTTP_STATUS.FOUND });

    return yield* handedOff(sandbox, name, account.value, returnPath).pipe(
      Effect.catch((refusal) => {
        if (!isPageLoad(request)) return Effect.fail(refusal);

        if (refusal.error === HOSTED_REFUSAL.NOT_FOUND.error)
          return Effect.succeed(notThisAccount(signIn));

        if (refusal.error === HOSTED_REFUSAL.AGENT_RETIRED.error)
          return Effect.succeed(noPreview(request, HOSTED_REFUSAL_STATUS[refusal.error]));

        return Effect.fail(refusal);
      }),
    );
  });

export function previewSignInApp(
  seams: PreviewSignInSeams,
): WebRoutes<DatabaseServices | PageLinks> {
  return Layer.mergeAll(
    HttpRouter.add(
      HTTP_METHOD.GET,
      PREVIEW_LINK.SIGN_IN_PATH,
      hostedRefusing(signInEndpoint(seams)),
    ),
    hostedNotFoundRoute,
  );
}

function askedPath(address: URL): string {
  const rest = address.pathname.slice(PREVIEW_LINK.PROXY_PATH.length);

  return `${rest.startsWith("/") ? rest : `/${rest}`}${address.search}`;
}

const sessionStep = (sandbox: PageSandbox, name: PreviewName, address: URL, now: number) =>
  Effect.gen(function* () {
    const member = readPreviewHandoff(
      sandbox,
      address.searchParams.get(PREVIEW_LINK.QUERY.TOKEN) ?? "",
      now,
    );

    if (member === undefined || !(yield* namesTokenAgent(name, member))) {
      return HttpServerResponse.text(NOT_SIGNED_IN, { status: HOSTED_HTTP_STATUS.UNAUTHORIZED });
    }

    const maxAge = Duration.toSeconds(PREVIEW_TOKEN_LIFETIME.SESSION);
    const cookie = `${PREVIEW_LINK.COOKIE}=${mintPreviewSession(sandbox, member, now)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
    const back = previewReturnPath(address.searchParams.get(PREVIEW_LINK.QUERY.RETURN));

    return HttpServerResponse.redirect(back, {
      status: HOSTED_HTTP_STATUS.FOUND,
      headers: { "Set-Cookie": cookie, "Cache-Control": "no-store" },
    });
  });

function isPageLoad(request: Request): boolean {
  return request.headers.get("sec-fetch-mode") === "navigate";
}

function isUnfurl(request: Request): boolean {
  return request.method === HTTP_METHOD.GET && !request.headers.has("sec-fetch-mode");
}

function signInFirst(sandbox: PageSandbox, name: PreviewName, request: Request, asked: string) {
  const [app] = sandbox.appOrigins;
  const signIn = new URL(PREVIEW_LINK.SIGN_IN_PATH, app);
  signIn.searchParams.set(PREVIEW_LINK.QUERY.PREVIEW, previewLabel(name));
  signIn.searchParams.set(PREVIEW_LINK.QUERY.RETURN, asked);

  if (isUnfurl(request)) {
    return HttpServerResponse.text(shareCardPage(app, signIn), {
      status: HOSTED_HTTP_STATUS.OK,
      contentType: "text/html; charset=utf-8",
      headers: NEVER_KEPT,
    });
  }

  if (request.method !== HTTP_METHOD.GET || !isPageLoad(request)) {
    return HttpServerResponse.text(NOT_SIGNED_IN, {
      status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
      headers: NEVER_KEPT,
    });
  }

  return HttpServerResponse.redirect(signIn, {
    status: HOSTED_HTTP_STATUS.FOUND,
    headers: { "Cache-Control": "no-store" },
  });
}

function noPreview(request: Request, status: number = HOSTED_HTTP_STATUS.NOT_FOUND) {
  const page = isPageLoad(request);

  return HttpServerResponse.text(page ? NO_PREVIEW_PAGE : NO_PREVIEW, {
    status,
    ...(page && { contentType: "text/html; charset=utf-8" }),
    headers: NEVER_KEPT,
  });
}

const drawnFor = (request: Request, cause: PreviewPageCause) =>
  isPageLoad(request) ? Effect.logInfo(`a preview drew its down page: ${cause}`) : Effect.void;

const noPreviewFor = (request: Request, cause: PreviewPageCause, status?: number) =>
  Effect.as(drawnFor(request, cause), noPreview(request, status));

const refusedAsPage = <R>(
  endpoint: Effect.Effect<HttpServerResponse.HttpServerResponse, HostedRefusal, R>,
) =>
  Effect.catch(endpoint, (refusal) =>
    Effect.flatMap(webRequest, (request) =>
      isPageLoad(request)
        ? noPreviewFor(request, PREVIEW_PAGE_CAUSE.REFUSED, HOSTED_REFUSAL_STATUS[refusal.error])
        : Effect.fail(refusal),
    ),
  );

function pollingAnswer(request: Request, text: string, page: string) {
  const headers = { ...NEVER_KEPT, "Retry-After": String(WAKING_POLL_SECONDS) };

  if (!isPageLoad(request)) {
    return HttpServerResponse.text(text, {
      status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
      headers,
    });
  }

  return HttpServerResponse.text(page, {
    status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
    contentType: "text/html; charset=utf-8",
    headers,
  });
}

function wakingPage(request: Request) {
  return pollingAnswer(request, WAKING, WAKING_PAGE);
}

const devServerDown = (request: Request) =>
  Effect.as(
    drawnFor(request, PREVIEW_PAGE_CAUSE.DEV_SERVER_DOWN),
    pollingAnswer(request, DEV_SERVER_DOWN, DEV_SERVER_DOWN_PAGE),
  );

function statusAnswer(ready: boolean) {
  return HttpServerResponse.text(JSON.stringify({ ready }), {
    status: HOSTED_HTTP_STATUS.OK,
    contentType: "application/json",
    headers: NEVER_KEPT,
  });
}

type PreviewReady = Extract<PreviewStanding, { readonly kind: typeof PREVIEW_STANDING.READY }>;

const RELAY_MISS = { STALE: "stale", DOWN: "down" } as const;

type RelayMiss = (typeof RELAY_MISS)[keyof typeof RELAY_MISS];

const relayed = (
  ready: PreviewReady,
  asked: string,
  init: RequestInit & { duplex?: "half" },
): Effect.Effect<Response | RelayMiss> =>
  proxyRequest(ready.proxy, ready.port, asked, init).pipe(
    Effect.map((answered) => {
      if (answered.headers.has(RELAYED_HEADER)) return answered;
      void answered.body?.cancel();

      return answered.status === HOSTED_HTTP_STATUS.UNAUTHORIZED || isRouteRefusal(answered)
        ? RELAY_MISS.STALE
        : RELAY_MISS.DOWN;
    }),
    Effect.tapError((failure) => Effect.logWarning("a preview's sandbox did not answer", failure)),
    Effect.orElseSucceed(() => RELAY_MISS.STALE),
  );

const serverAnswers = (answered: Response) => {
  void answered.body?.cancel();

  return (
    !answered.headers.has(NOT_RUNNING_HEADER) &&
    !answered.headers.has(STARTING_HEADER) &&
    answered.status < HOSTED_HTTP_STATUS.BAD_GATEWAY
  );
};

const forwardedInit = (request: Request, origin: string): RequestInit & { duplex?: "half" } => {
  const headers = new Headers();

  for (const [name, value] of request.headers) {
    if (!DROPPED_REQUEST_HEADERS.has(name)) headers.set(name, value);
  }

  const cookies = cookiesBesidePreview(request.headers.get("cookie") ?? "");

  if (cookies !== undefined) headers.set("cookie", cookies);
  headers.set(PREVIEW_ORIGIN_HEADER, origin);
  const hasBody = request.method !== HTTP_METHOD.GET && request.method !== "HEAD";

  return {
    method: request.method,
    headers,
    ...(hasBody && { body: request.body, duplex: "half" }),
  };
};

const passedBack = (request: Request, answered: Response, proxyUrl: string, origin: string) => {
  if (answered.headers.has(STARTING_HEADER)) return Effect.succeed(wakingPage(request));

  if (answered.headers.has(NOT_RUNNING_HEADER)) return devServerDown(request);
  const back = new Headers();

  for (const [name, value] of answered.headers) {
    if (name === "set-cookie" || DROPPED_RESPONSE_HEADERS.has(name)) continue;
    back.set(name, value);
  }

  for (const cookie of answered.headers.getSetCookie()) back.append("set-cookie", cookie);

  for (const [name, value] of Object.entries(NEVER_KEPT)) back.set(name, value);
  const proxyOrigin = new URL(proxyUrl).origin;
  const location = answered.headers.get("location") ?? "";

  if (location.startsWith(proxyOrigin)) {
    back.set("location", `${origin}${location.slice(proxyOrigin.length)}`);
  }

  return Effect.succeed(
    HttpServerResponse.fromWeb(
      new Response(answered.body, { status: answered.status, headers: back }),
    ),
  );
};

export interface PreviewProxySeams {
  readonly sandbox: Layer.Layer<
    AgentSandbox,
    never,
    DatabaseServices | HostedEnvironment | SandboxRegistry
  >;
}

const proxyEndpoint = (seams: PreviewProxySeams) =>
  Effect.gen(function* () {
    const request = yield* webRequest;
    const sandbox = yield* pageSandbox;
    const address = new URL(request.url);
    const name = previewNameOfHost(sandbox, address.host);

    if (name === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    const now = yield* Clock.currentTimeMillis;
    const asked = askedPath(address);

    if (asked.split("?")[0] === PREVIEW_LINK.SESSION_PATH) {
      return yield* sessionStep(sandbox, name, new URL(asked, address.origin), now);
    }

    const member = readPreviewSession(
      sandbox,
      previewCookieOf(request.headers.get("cookie") ?? "") ?? "",
      now,
    );

    if (member === undefined || !(yield* namesTokenAgent(name, member))) {
      return signInFirst(sandbox, name, request, asked);
    }

    const { sessionId } = yield* reachedAgentSession(
      yield* memberDb(member.userId),
      member.agentId,
    );

    if (sessionId === undefined) return yield* noPreviewFor(request, PREVIEW_PAGE_CAUSE.NO_SESSION);

    const onSandbox = <A>(
      call: (agent: AgentSandboxService) => Effect.Effect<A, SandboxError | PortProxyRefused>,
    ) =>
      Effect.provide(
        Effect.gen(function* () {
          return yield* sandboxOrUpstream(call(yield* AgentSandbox));
        }),
        seams.sandbox,
      );

    const status = asked.split("?")[0] === PREVIEW_LINK.STATUS_PATH;

    const unready = (preview: PreviewUnready) =>
      Effect.gen(function* () {
        if (preview.kind === PREVIEW_STANDING.NONE)
          return status
            ? statusAnswer(true)
            : yield* noPreviewFor(request, PREVIEW_PAGE_CAUSE.NOTHING_SHARED);

        if (preview.state === SANDBOX_STATE.STOPPED) {
          yield* afterResponse(
            "a preview woke its agent's sandbox",
            Effect.ignore(onSandbox((agent) => agent.resume(sessionId))),
          );
        }

        return status ? statusAnswer(false) : wakingPage(request);
      });

    const preview = yield* onSandbox((agent) => agent.preview(sessionId));

    if (preview.kind !== PREVIEW_STANDING.READY) return yield* unready(preview);
    const target = new URL(asked, preview.proxy.url);

    if (target.origin !== new URL(preview.proxy.url).origin) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const answered = yield* relayed(
      preview,
      status ? "/" : asked,
      status ? { method: HTTP_METHOD.GET } : forwardedInit(request, previewOrigin(sandbox, name)),
    );

    if (!(answered instanceof Response)) {
      const stale = answered === RELAY_MISS.STALE;

      return yield* unready(yield* onSandbox((agent) => agent.revivePreview(sessionId, stale)));
    }

    if (status) return statusAnswer(serverAnswers(answered));

    return yield* passedBack(request, answered, preview.proxy.url, previewOrigin(sandbox, name));
  });

const upstreamOf = (seams: PreviewProxySeams, name: PreviewName, member: PreviewMember) =>
  Effect.gen(function* (): Effect.fn.Return<
    PreviewUpstream,
    HostedRefusal,
    DatabaseServices | HostedEnvironment | SandboxRegistry
  > {
    if (!(yield* namesTokenAgent(name, member))) {
      return { status: HOSTED_HTTP_STATUS.UNAUTHORIZED };
    }

    const { sessionId } = yield* reachedAgentSession(
      yield* memberDb(member.userId),
      member.agentId,
    );

    if (sessionId === undefined) return { status: HOSTED_HTTP_STATUS.NOT_FOUND };

    const preview = yield* Effect.provide(
      Effect.gen(function* () {
        return yield* sandboxOrUpstream((yield* AgentSandbox).preview(sessionId));
      }),
      seams.sandbox,
    );

    if (preview.kind === PREVIEW_STANDING.READY) {
      return { url: preview.proxy.url, headers: portProxyHeaders(preview.proxy, preview.port) };
    }

    return {
      status:
        preview.kind === PREVIEW_STANDING.WAKING
          ? HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE
          : HOSTED_HTTP_STATUS.NOT_FOUND,
    };
  }).pipe(
    Effect.catch((refusal) => Effect.succeed({ status: HOSTED_REFUSAL_STATUS[refusal.error] })),
  );

export const previewUpstreams = (seams: PreviewProxySeams) =>
  Effect.map(
    Effect.context<DatabaseServices | HostedEnvironment | SandboxRegistry>(),
    (context) =>
      (name: PreviewName, member: PreviewMember): Effect.Effect<PreviewUpstream> =>
        Effect.provideContext(upstreamOf(seams, name, member), context),
  );

export function previewProxyApp(
  seams: PreviewProxySeams,
): WebRoutes<DatabaseServices | HostedEnvironment | PageLinks | SandboxRegistry> {
  return HttpRouter.add(ANY_METHOD, ANY_PATH, hostedRefusing(refusedAsPage(proxyEndpoint(seams))));
}
