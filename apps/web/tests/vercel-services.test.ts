import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import { test } from "vitest";
import { readVercelConfig } from "../server/function-rewrites";

const SERVICE = { WEB: "web" } as const;

const WEB = fileURLToPath(new URL("..", import.meta.url));

const vercel = await readVercelConfig(WEB);

/** A condition a route or a rewrite holds a request to: the host it was made to, as a pattern of its spellings. */
interface HostCondition {
  readonly type: "host";
  readonly value: { readonly re: string };
}

/**
 * A route of the web service as the platform reads it: a rewrite to a file
 * of the build and the headers sent beside it, held to one host where it
 * names one, with the status it is answered with where it names one, or the
 * request headers it takes off; a redirect's status and `Location`; or
 * headers alone that routing carries on past (`continue`).
 */
interface WebRoute {
  readonly src: string;
  readonly has?: readonly HostCondition[];
  readonly dest?: string;
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly transforms?: readonly {
    readonly type: string;
    readonly op: string;
    readonly target: { readonly key: string };
  }[];
  readonly continue?: true;
}

/** The app's own host: any host but the sandbox's answers alike. */
const APP_HOST = "tryluke.dev";

/** Whether a request made to the host meets every condition a route or a rewrite holds it to. */
function heldTo(entry: { readonly has?: readonly HostCondition[] }, host: string): boolean {
  return (entry.has ?? []).every((condition) => new RegExp(condition.value.re, "u").test(host));
}

/**
 * An answer's headers by their lower-cased names, a later route's standing in
 * for an earlier one's of the same name, and every value the routes it passed
 * named for each.
 */
interface AnswerHeaders {
  readonly headers: ReadonlyMap<string, string>;
  readonly named: ReadonlyMap<string, readonly string[]>;
}

/**
 * What the web service answers a path with: the file of the build a route
 * rewrote it to, with the status the route forces where it names one, or the
 * path left to the build's own files (`file` undefined), with the headers its
 * routes laid on it; or a redirect.
 */
type Served =
  | ({ readonly file: string | undefined; readonly forced?: number } & AnswerHeaders)
  | { readonly status: number; readonly location: string };

const WEB_ROUTES: readonly WebRoute[] = vercel.services[SERVICE.WEB].routes;

/**
 * What the web service answers a path made to a host with, the app's unless
 * named, read as Vercel reads its routes, in order: each whose pattern
 * matches the whole path, in its own case, and whose conditions the request
 * meets lays its headers on the answer, a later route's header standing in
 * for an earlier one of the same name; one that continues lets routing go on,
 * and the first that does not rewrites the path to its destination, the
 * pattern's groups written in, or redirects it. Where none does, the path is
 * left to the build's own files.
 */
function servedBy(path: string, host = APP_HOST): Served {
  const headers = new Map<string, string>();
  const named = new Map<string, string[]>();

  for (const route of WEB_ROUTES) {
    const pattern = new RegExp(`^${route.src}$`, "u");

    if (!heldTo(route, host) || !pattern.test(path)) continue;

    for (const [name, value] of Object.entries(route.headers ?? {})) {
      const key = name.toLowerCase();
      headers.set(key, value);
      named.set(key, [...(named.get(key) ?? []), value]);
    }

    if (route.continue) continue;

    if (route.dest !== undefined) {
      const file = path.replace(pattern, route.dest);

      return route.status === undefined
        ? { file, headers, named }
        : { file, forced: route.status, headers, named };
    }

    return {
      status: route.status ?? 0,
      location: path.replace(pattern, route.headers?.Location ?? ""),
    };
  }

  return { file: undefined, headers, named };
}

const servedFile = (path: string, host = APP_HOST) => {
  const served = servedBy(path, host);

  return "file" in served ? served.file : undefined;
};

/** The headers a path is answered with, where it is answered rather than redirected. */
function answeredHeaders(path: string): AnswerHeaders {
  const served = servedBy(path);
  assert.ok("headers" in served, `${path} is answered, not redirected`);

  return served;
}

/**
 * The policies a browser may be sent with an answer: every distinct value its
 * routes named for its Content Security Policy. Vercel documents no
 * precedence between two routes naming one header, so where they name one
 * policy the browser enforces exactly it, whether the later stands in for the
 * earlier or both are sent; where they name two, it may enforce both at once.
 */
function policiesSent(answer: AnswerHeaders): ReadonlySet<string> {
  return new Set(answer.named.get("content-security-policy"));
}

/** A policy's directives by name, each with its sources. */
function directivesOf(policy: string): ReadonlyMap<string, readonly string[]> {
  return new Map(
    policy.split(";").map((directive) => {
      const [name = "", ...sources] = directive.trim().split(/\s+/u);

      return [name, sources];
    }),
  );
}

test("every path the web app is served at sends its own Content Security Policy and no other, refuses to be framed, keeps the connect tabs it opens, and is never sniffed", () => {
  const app = WEB_ROUTES.filter((route) => route.dest === "/app.html");
  assert.ok(app.length > 0);

  for (const path of ["/app", "/app/", "/acme/plan/p1", "/acme/inbox", "/acme/settings/agents"]) {
    const answer = answeredHeaders(path);
    const { headers } = answer;
    // The app is sent its own policy alone, never the site's beside it to be enforced too.
    assert.deepEqual([...policiesSent(answer)], [headers.get("content-security-policy")], path);
    const directives = directivesOf(headers.get("content-security-policy") ?? "");
    assert.deepEqual(directives.get("default-src"), ["'self'"], path);
    // Files changed colors its diffs with Pierre's Highlights, one WebAssembly module, which this alone lets the app compile.
    assert.deepEqual(directives.get("script-src"), ["'self'", "'wasm-unsafe-eval'"], path);
    assert.deepEqual(directives.get("object-src"), ["'none'"], path);
    assert.deepEqual(directives.get("base-uri"), ["'self'"], path);
    assert.deepEqual(directives.get("form-action"), ["'self'"], path);
    assert.deepEqual(directives.get("frame-ancestors"), ["'none'"], path);
    // An agent's page is framed from the sandbox's own site (`@repo/features/page-frame`), and no other.
    assert.deepEqual(directives.get("frame-src"), ["'self'", PAGE_SANDBOX_ORIGIN], path);
    // The installed app's manifest and its icons are the site's own files.
    assert.deepEqual(directives.get("manifest-src"), ["'self'"], path);
    assert.ok(directives.get("img-src")?.includes("'self'"), path);
    // The tab reaches the processor for session replay through its own origin
    // (`@repo/features/posthog-proxy`), and Sentry's ingest in the organization's region,
    // and no other address.
    assert.deepEqual(
      directives.get("connect-src"),
      ["'self'", "https://*.ingest.us.sentry.io"],
      path,
    );
    assert.equal(headers.get("x-frame-options"), "DENY", path);
    assert.equal(headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(headers.get("referrer-policy"), "strict-origin-when-cross-origin", path);
    // A cross-origin opener loses its hold on the tab, while a connect tab the app opens
    // keeps the app's hold until it leaves for its provider (`src/app/connect-tab.ts`).
    assert.equal(headers.get("cross-origin-opener-policy"), "same-origin-allow-popups", path);
    // Calls and dictation ask for the microphone.
    assert.ok(
      headers.get("permissions-policy")?.split(/,\s*/u).includes("microphone=(self)"),
      path,
    );
  }

  // An API answer's headers are its handler's own; no page's route reaches it.
  for (const path of [
    "/api/tasks/x/description/revisions",
    "/api/workspaces/w1/photo",
    "/api/auth/get-session",
  ]) {
    assert.equal(answeredHeaders(path).headers.size, 0, path);
  }
});

test("PostHog's path passes what the browser sends on to PostHog, without this origin's cookies or a page's headers", () => {
  for (const [path, upstream] of [
    [`${POSTHOG_PROXY.PATH}/i/v0/e/`, "https://us.i.posthog.com/i/v0/e/"],
    [`${POSTHOG_PROXY.PATH}/s/`, "https://us.i.posthog.com/s/"],
    [
      `${POSTHOG_PROXY.PATH}/static/recorder.js`,
      "https://us-assets.i.posthog.com/static/recorder.js",
    ],
    [
      `${POSTHOG_PROXY.PATH}/array/phc_test/config.js`,
      "https://us-assets.i.posthog.com/array/phc_test/config.js",
    ],
  ] as const) {
    assert.equal(servedFile(path), upstream, path);
    assert.equal(answeredHeaders(path).headers.size, 0, path);

    const route = WEB_ROUTES.find(
      (each) =>
        !each.continue && heldTo(each, APP_HOST) && new RegExp(`^${each.src}$`, "iu").test(path),
    );

    // The session cookie is this origin's, and Vercel passes on every header a rewrite does not take off.
    assert.ok(
      route?.transforms?.some(
        (transform) =>
          transform.type === "request.headers" &&
          transform.op === "delete" &&
          transform.target.key === "cookie",
      ),
      path,
    );
  }
});
