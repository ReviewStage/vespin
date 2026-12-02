import { BRAND_PALETTE, MARK_ART } from "@repo/brand";
import type { DatabaseServices } from "@repo/database/core/query";
import { agentIdOfTaskNumber } from "@repo/database/models/task-number-store";
import { PREVIEW_SIGN_IN } from "@repo/features/preview-sign-in";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import type { Sandbox, SandboxError } from "@repo/sandbox";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import {
  AgentSandbox,
  type AgentSandboxService,
  PREVIEW_STANDING,
} from "../agents/terminal/agent-sandbox.js";
import { NOT_RUNNING_HEADER, STARTING_HEADER } from "../agents/terminal/preview-relay.js";
import { reachedAgentSession, sandboxOrUpstream } from "../agents/terminal/sandbox-reach.js";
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
  mintPreviewHandoff,
  mintPreviewSession,
  PREVIEW_LINK,
  PREVIEW_NAME_KIND,
  PREVIEW_TOKEN_LIFETIME,
  type PreviewMember,
  type PreviewName,
  previewLabel,
  previewNameOfHost,
  previewNameOfLabel,
  previewOrigin,
  previewReturnPath,
  readPreviewHandoff,
  readPreviewSession,
} from "./preview-links.js";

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
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
]);

const NEVER_KEPT = { "Vercel-CDN-Cache-Control": "no-store" } as const;

const NOT_SIGNED_IN = "Sign in to view this preview.";
const NO_PREVIEW = "Nothing running here.";
const WAKING = "Waking up the preview. This page reloads when it's ready.";

const WAKING_POLL_SECONDS = 2;

const PAGE_STYLE = `:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:0 24px;font:15px/1.5 system-ui,sans-serif;background:${BRAND_PALETTE.LIGHT.GROUND};color:${BRAND_PALETTE.LIGHT.TEXT_MUTED};text-align:center}svg{color:${BRAND_PALETTE.LIGHT.ACCENT}}h1{font-size:17px;color:${BRAND_PALETTE.LIGHT.TEXT};margin:16px 0 6px}@media (prefers-color-scheme:dark){body{background:${BRAND_PALETTE.DARK.GROUND};color:${BRAND_PALETTE.DARK.TEXT_MUTED}}svg{color:${BRAND_PALETTE.DARK.ACCENT}}h1{color:${BRAND_PALETTE.DARK.TEXT}}}`;

const PAGE_MARK = `<svg viewBox="${MARK_ART.VIEW_BOX}" width="40" height="40" role="img" aria-label="${PRODUCT_NAME}"><path d="${MARK_ART.PATH}" fill="currentColor"/></svg>`;

function previewPage(page: {
  readonly title: string;
  readonly line: string;
  readonly head?: string;
  readonly end?: string;
}): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${page.head ?? ""}<title>${page.title}</title><style>${PAGE_STYLE}</style></head><body><main>${PAGE_MARK}<h1>${page.title}</h1><p>${page.line}</p></main>${page.end ?? ""}</body></html>`;
}

const NO_PREVIEW_PAGE = previewPage({
  title: "Nothing running here",
  line: "The dev server may have been stopped, or the agent may have been archived.",
});

const WAKING_PAGE = previewPage({
  title: "Waking up the preview",
  line: "This page reloads when it's ready.",
  head: '<noscript><meta http-equiv="refresh" content="5"></noscript>',
  end: `<script>(function poll(){fetch("${PREVIEW_LINK.STATUS_PATH}",{cache:"no-store",credentials:"same-origin"}).then(function(r){return r.ok?r.json():{ready:false}}).catch(function(){return {ready:false}}).then(function(s){if(s.ready)location.reload();else setTimeout(poll,${WAKING_POLL_SECONDS * 1000})})})()</script>`,
});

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
    line: `<a href="${signIn.href.replaceAll("&", "&amp;")}">Sign in</a> to view this preview.`,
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
    : hostedStoreOrUnavailable(agentIdOfTaskNumber(userId, name.slug, name.number, name.agentHead));

const namesTokenAgent = (name: PreviewName, member: PreviewMember) =>
  Effect.map(
    previewAgentFor(member.userId, name),
    (found) => Option.getOrUndefined(found) === member.agentId,
  );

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

    if (Option.isNone(account)) {
      const here = `${address.pathname}${address.search}`;
      const signIn = `${SIGN_IN_PAGE.PATH}?${new URLSearchParams({ [SIGN_IN_PAGE.RETURN]: here })}`;

      return HttpServerResponse.redirect(signIn, { status: HOSTED_HTTP_STATUS.FOUND });
    }

    const found = yield* previewAgentFor(account.value, name);

    if (Option.isNone(found)) return yield* Effect.fail<HostedRefusal>(HOSTED_REFUSAL.NOT_FOUND);
    const agentId = found.value;
    yield* reachedAgentSession(account.value, agentId);

    const token = mintPreviewHandoff(
      sandbox,
      { userId: account.value, agentId },
      yield* Clock.currentTimeMillis,
    );

    const target = new URL(PREVIEW_LINK.SESSION_PATH, previewOrigin(sandbox, name));
    target.searchParams.set(PREVIEW_LINK.QUERY.TOKEN, token);
    target.searchParams.set(PREVIEW_LINK.QUERY.RETURN, returnPath);

    return HttpServerResponse.redirect(target, { status: HOSTED_HTTP_STATUS.FOUND });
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

function previewCookie(request: Request): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");

    if (name === PREVIEW_LINK.COOKIE) return value.join("=");
  }

  return undefined;
}

function cookiesWithoutPreview(request: Request): string | undefined {
  const kept = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !part.startsWith(`${PREVIEW_LINK.COOKIE}=`));

  return kept.length === 0 ? undefined : kept.join("; ");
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

const refusedAsPage = <R>(
  endpoint: Effect.Effect<HttpServerResponse.HttpServerResponse, HostedRefusal, R>,
) =>
  Effect.catch(endpoint, (refusal) =>
    Effect.flatMap(webRequest, (request) =>
      isPageLoad(request)
        ? Effect.succeed(noPreview(request, HOSTED_REFUSAL_STATUS[refusal.error]))
        : Effect.fail(refusal),
    ),
  );

function wakingPage(request: Request) {
  const headers = { ...NEVER_KEPT, "Retry-After": String(WAKING_POLL_SECONDS) };

  if (!isPageLoad(request)) {
    return HttpServerResponse.text(WAKING, {
      status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
      headers,
    });
  }

  return HttpServerResponse.text(WAKING_PAGE, {
    status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
    contentType: "text/html; charset=utf-8",
    headers,
  });
}

function statusAnswer(ready: boolean) {
  return HttpServerResponse.text(JSON.stringify({ ready }), {
    status: HOSTED_HTTP_STATUS.OK,
    contentType: "application/json",
    headers: NEVER_KEPT,
  });
}

const serverAnswers = (upstream: string) =>
  Effect.tryPromise(() => fetch(upstream, { redirect: "manual" })).pipe(
    Effect.map((answered) => {
      void answered.body?.cancel();

      return (
        answered.headers.has(NOT_RUNNING_HEADER) ||
        (!answered.headers.has(STARTING_HEADER) && answered.status < HOSTED_HTTP_STATUS.BAD_GATEWAY)
      );
    }),
    Effect.orElseSucceed(() => false),
  );

const passedOn = (request: Request, upstream: string, origin: string, asked: string) =>
  Effect.gen(function* () {
    const headers = new Headers();

    for (const [name, value] of request.headers) {
      if (!DROPPED_REQUEST_HEADERS.has(name)) headers.set(name, value);
    }

    const cookies = cookiesWithoutPreview(request);

    if (cookies !== undefined) headers.set("cookie", cookies);
    const hasBody = request.method !== HTTP_METHOD.GET && request.method !== "HEAD";

    const init: RequestInit & { duplex?: "half" } = {
      method: request.method,
      headers,
      redirect: "manual",
      ...(hasBody && { body: request.body, duplex: "half" }),
    };

    const routeOrigin = new URL(upstream).origin;
    const target = new URL(`${routeOrigin}${asked}`);

    if (target.origin !== routeOrigin) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    const answered = yield* Effect.tryPromise(() => fetch(target, init)).pipe(
      Effect.tapError((failure) =>
        Effect.logWarning("a preview's sandbox did not answer", failure),
      ),
      Effect.mapError(() => HOSTED_REFUSAL.UPSTREAM_ERROR),
    );

    if (answered.headers.has(STARTING_HEADER)) return wakingPage(request);

    if (answered.headers.has(NOT_RUNNING_HEADER)) return noPreview(request);
    const back = new Headers();

    for (const [name, value] of answered.headers) {
      if (name === "set-cookie" || DROPPED_RESPONSE_HEADERS.has(name)) continue;
      back.set(name, value);
    }

    for (const cookie of answered.headers.getSetCookie()) back.append("set-cookie", cookie);

    for (const [name, value] of Object.entries(NEVER_KEPT)) back.set(name, value);
    const location = answered.headers.get("location") ?? "";

    if (location.startsWith(routeOrigin)) {
      back.set("location", `${origin}${location.slice(routeOrigin.length)}`);
    }

    return HttpServerResponse.fromWeb(
      new Response(answered.body, { status: answered.status, headers: back }),
    );
  });

export interface PreviewProxySeams {
  readonly sandbox: Layer.Layer<AgentSandbox, never, DatabaseServices | Sandbox>;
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

    const member = readPreviewSession(sandbox, previewCookie(request) ?? "", now);

    if (member === undefined || !(yield* namesTokenAgent(name, member))) {
      return signInFirst(sandbox, name, request, asked);
    }

    const { sessionId } = yield* reachedAgentSession(member.userId, member.agentId);

    if (sessionId === undefined) return noPreview(request);

    const onSandbox = <A>(call: (agent: AgentSandboxService) => Effect.Effect<A, SandboxError>) =>
      Effect.provide(
        Effect.gen(function* () {
          return yield* sandboxOrUpstream(call(yield* AgentSandbox));
        }),
        seams.sandbox,
      );

    const status = asked.split("?")[0] === PREVIEW_LINK.STATUS_PATH;
    const preview = yield* onSandbox((agent) => agent.preview(sessionId));

    if (preview.kind === PREVIEW_STANDING.NONE)
      return status ? statusAnswer(true) : noPreview(request);

    if (preview.kind === PREVIEW_STANDING.WAKING) {
      if (preview.state === SANDBOX_STATE.STOPPED) {
        yield* afterResponse(
          "a preview woke its agent's sandbox",
          Effect.ignore(onSandbox((agent) => agent.resume(sessionId))),
        );
      }

      return status ? statusAnswer(false) : wakingPage(request);
    }

    if (status) return statusAnswer(yield* serverAnswers(preview.url));

    return yield* passedOn(request, preview.url, previewOrigin(sandbox, name), asked);
  });

export function previewProxyApp(
  seams: PreviewProxySeams,
): WebRoutes<DatabaseServices | PageLinks | Sandbox> {
  return HttpRouter.add(ANY_METHOD, ANY_PATH, hostedRefusing(refusedAsPage(proxyEndpoint(seams))));
}
