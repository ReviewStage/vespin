import { HOSTED_SERVICE_PATH } from "@repo/features";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import type { Effect } from "effect";
import { AUTH_PATH_PREFIX } from "../auth/auth-app.js";
import { authDeployment } from "../auth/auth-deployment.js";
import { previewNameOfHost } from "../previews/preview-links.js";
import { EARLY_REFUSAL, refusedEarly } from "./early-refusal.js";
import { errorResponse, HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "./http.js";

const SAFE_METHOD = { GET: "GET", HEAD: "HEAD", OPTIONS: "OPTIONS" } as const;

const SAFE_METHODS: ReadonlySet<string> = new Set(Object.values(SAFE_METHOD));

const REQUEST_HEADER = {
  COOKIE: "cookie",
  ORIGIN: "origin",
  FETCH_SITE: "sec-fetch-site",
} as const;

const SAME_ORIGIN_FETCH = "same-origin";

const PREVIEW_HOSTS = { origin: PAGE_SANDBOX_ORIGIN } as const;

const PREVIEW_PROTOCOL = new URL(PAGE_SANDBOX_ORIGIN).protocol;

function carriesCookie(request: Request): boolean {
  return (request.headers.get(REQUEST_HEADER.COOKIE) ?? "").trim() !== "";
}

function betterAuthPath(request: Request): boolean {
  return new URL(request.url).pathname.startsWith(AUTH_PATH_PREFIX);
}

function previewToItself(request: Request, origin: string): boolean {
  const { host } = new URL(request.url);

  return (
    origin === `${PREVIEW_PROTOCOL}//${host}` &&
    previewNameOfHost(PREVIEW_HOSTS, host) !== undefined
  );
}

function sentByOwnPage(request: Request, ownOrigins: ReadonlySet<string>): boolean {
  const origin = request.headers.get(REQUEST_HEADER.ORIGIN);

  if (origin !== null) return ownOrigins.has(origin) || previewToItself(request, origin);

  return request.headers.get(REQUEST_HEADER.FETCH_SITE) === SAME_ORIGIN_FETCH;
}

function crossSiteCookieRequest(request: Request, ownOrigins: ReadonlySet<string>): boolean {
  if (SAFE_METHODS.has(request.method)) return false;

  if (!carriesCookie(request)) return false;

  return !betterAuthPath(request) && !sentByOwnPage(request, ownOrigins);
}

const SERVICE_PATHS: ReadonlySet<string> = new Set(Object.values(HOSTED_SERVICE_PATH));

function servicePath(request: Request): string | undefined {
  const { pathname } = new URL(request.url);

  return SERVICE_PATHS.has(pathname) ? pathname : undefined;
}

export type CookieOriginGuard = (request: Request) => Response | undefined;

export function cookieOriginGuard(
  variables: Record<string, string | undefined>,
  report: (refused: Effect.Effect<void>) => void,
): CookieOriginGuard {
  const ownOrigins: ReadonlySet<string> = new Set(authDeployment(variables).ownOrigins);

  return (request) => {
    if (!crossSiteCookieRequest(request, ownOrigins)) return undefined;
    report(refusedEarly(EARLY_REFUSAL.CROSS_SITE_COOKIE, servicePath(request)));

    return errorResponse(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED);
  };
}
