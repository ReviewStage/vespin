import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { DESKTOP_DOWNLOAD_URL } from "@repo/features/desktop-download";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import { expect, test } from "vitest";
import { readVercelConfig } from "../server/function-rewrites";

const SERVICE = { WEB: "web" } as const;

const WEB = fileURLToPath(new URL("..", import.meta.url));

const vercel = await readVercelConfig(WEB);

type RouteCondition =
  | { readonly type: "host"; readonly value: { readonly re: string } }
  | { readonly type: "header"; readonly key: string };

interface WebRoute {
  readonly src: string;
  readonly has?: readonly RouteCondition[];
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

const APP_HOST = "tryluke.dev";

function heldTo(entry: { readonly has?: readonly RouteCondition[] }, host: string): boolean {
  return (entry.has ?? []).every(
    (condition) => condition.type === "host" && new RegExp(condition.value.re, "u").test(host),
  );
}

interface AnswerHeaders {
  readonly headers: ReadonlyMap<string, string>;
  readonly named: ReadonlyMap<string, readonly string[]>;
}

type Served =
  | ({ readonly file: string | undefined; readonly forced?: number } & AnswerHeaders)
  | { readonly status: number; readonly location: string };

const WEB_ROUTES: readonly WebRoute[] = vercel.services[SERVICE.WEB].routes.flatMap((route) =>
  "src" in route ? [route] : [],
);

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

function answeredHeaders(path: string): AnswerHeaders {
  const served = servedBy(path);
  assert.ok("headers" in served, `${path} is answered, not redirected`);

  return served;
}

function policiesSent(answer: AnswerHeaders): ReadonlySet<string> {
  return new Set(answer.named.get("content-security-policy"));
}

function directivesOf(policy: string): ReadonlyMap<string, readonly string[]> {
  return new Map(
    policy.split(";").map((directive) => {
      const [name = "", ...sources] = directive.trim().split(/\s+/u);

      return [name, sources];
    }),
  );
}

test("every path the web app is served at sends its own Content Security Policy and no other, runs only its own scripts and the boot scripts it inlines by digest, refuses to be framed, keeps the connect tabs it opens, and is never sniffed", () => {
  const app = WEB_ROUTES.filter((route) => route.dest === "/app.html");
  assert.ok(app.length > 0);

  for (const path of ["/app", "/app/", "/acme/plan/p1", "/acme/inbox", "/acme/settings/agents"]) {
    const answer = answeredHeaders(path);
    const { headers } = answer;
    assert.deepEqual([...policiesSent(answer)], [headers.get("content-security-policy")], path);
    const directives = directivesOf(headers.get("content-security-policy") ?? "");
    assert.deepEqual(directives.get("default-src"), ["'self'"], path);
    const [self, wasm, ...inlined] = directives.get("script-src") ?? [];
    assert.deepEqual([self, wasm], ["'self'", "'wasm-unsafe-eval'"], path);
    assert.equal(inlined.length, 3, path);
    assert.ok(
      inlined.every((source) => /^'sha256-[A-Za-z0-9+/]{43}='$/u.test(source)),
      path,
    );
    assert.deepEqual(directives.get("object-src"), ["'none'"], path);
    assert.deepEqual(directives.get("base-uri"), ["'self'"], path);
    assert.deepEqual(directives.get("form-action"), ["'self'"], path);
    assert.deepEqual(directives.get("frame-ancestors"), ["'none'"], path);
    assert.deepEqual(directives.get("frame-src"), ["'self'", PAGE_SANDBOX_ORIGIN], path);
    assert.deepEqual(directives.get("manifest-src"), ["'self'"], path);
    assert.ok(directives.get("img-src")?.includes("'self'"), path);
    assert.deepEqual(
      directives.get("connect-src"),
      ["'self'", "https://*.ingest.us.sentry.io", "https://vercel.com/api/blob/"],
      path,
    );
    assert.equal(headers.get("x-frame-options"), "DENY", path);
    assert.equal(headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(headers.get("referrer-policy"), "strict-origin-when-cross-origin", path);
    assert.equal(headers.get("cross-origin-opener-policy"), "same-origin-allow-popups", path);
    assert.ok(
      headers.get("permissions-policy")?.split(/,\s*/u).includes("microphone=(self)"),
      path,
    );
  }

  for (const path of [
    "/api/tasks/x/description/revisions",
    "/api/workspaces/w1/photo",
    "/api/auth/get-session",
  ]) {
    assert.equal(answeredHeaders(path).headers.size, 0, path);
  }
});

test("the app's page, and nothing else, lets Sentry profile its scripts", () => {
  for (const path of ["/app", "/connect/github", "/acme/plan/p1", "/acme"]) {
    expect(servedFile(path), path).toBe("/app.html");
    expect(answeredHeaders(path).headers.get("document-policy"), path).toBe("js-profiling");
  }

  for (const path of ["/", "/demo", "/admin", "/sign-in", "/api/live/socket", "/assets/app.js"]) {
    expect(answeredHeaders(path).headers.has("document-policy"), path).toBe(false);
  }
});

test("a workspace's Drafts & sent, Search, and Machines open the web app on a full page load, not the landing page", () => {
  for (const path of ["/acme/drafts", "/acme/search", "/acme/machines"]) {
    expect(servedFile(path), path).toBe("/app.html");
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

test("an asset chunk is cached for good only once its file is found, so a 404 under its URL is never kept", () => {
  const routes = vercel.services[SERVICE.WEB].routes;
  const found = routes.findIndex((route) => "handle" in route && route.handle === "hit");

  const cachedForGood = routes.flatMap((route, at) =>
    "src" in route &&
    new RegExp(`^${route.src}$`, "u").test("/assets/app-CJFYRXq1.js") &&
    Object.values(route.headers ?? {}).some((value) => value.includes("immutable"))
      ? [at]
      : [],
  );

  assert.ok(found >= 0);
  assert.ok(cachedForGood.length > 0);
  assert.ok(cachedForGood.every((at) => at > found));
});

test("marketing and changelog pages allow public Vercel Blob images and media in their CSP", () => {
  for (const path of ["/changelog", "/changelog/0.66.0", "/guides"]) {
    const { headers } = answeredHeaders(path);
    const directives = directivesOf(headers.get("content-security-policy") ?? "");
    expect(directives.get("img-src"), path).toContain("https://*.public.blob.vercel-storage.com");
    expect(directives.get("media-src"), path).toContain("https://*.public.blob.vercel-storage.com");
  }
});

test("a changelog or email image URL redirects to the same path on the public Vercel Blob store, while changelog pages and the feed stay served", () => {
  const BLOB_ORIGIN = "https://iaomubpshw77mzxr.public.blob.vercel-storage.com";

  for (const path of [
    "/changelog/email/2026-11-16/vespin-icon.png",
    "/changelog/0.63.0/inbox-focus-view.png",
    "/changelog/0.40.0/demo.gif",
    "/changelog/0.70.0/clip.webm",
  ]) {
    expect(servedBy(path), path).toEqual({ status: 308, location: `${BLOB_ORIGIN}${path}` });
  }

  expect(servedFile("/changelog")).toBe("/changelog.html");
  expect(servedFile("/changelog/0.63.0")).toBe("/changelog/0.63.0.html");
  expect(servedFile("/changelog/page/2")).toBe("/changelog/page/2.html");
  expect(servedFile("/changelog/rss.xml")).toBeUndefined();
});

test("/llm-info serves its own page rather than opening as a workspace", () => {
  expect(servedFile("/llm-info")).toBe("/llm-info.html");
  expect(servedBy("/llm-info/")).toEqual({ status: 308, location: "/llm-info" });
});

test("/download/thanks serves its own page, while /download still answers with the Mac app", () => {
  expect(servedFile("/download/thanks")).toBe("/download/thanks.html");
  expect(servedBy("/download/thanks/")).toEqual({ status: 308, location: "/download/thanks" });
  expect(servedBy("/download")).toMatchObject({ status: 302, location: DESKTOP_DOWNLOAD_URL });
});

test("/discord redirects to the Discord invite rather than opening as a workspace", () => {
  for (const path of ["/discord", "/discord/"]) {
    expect(servedBy(path), path).toEqual({
      status: 302,
      location: "https://discord.gg/vttY29RUbP",
    });
  }
});

test("a guide image URL redirects to the same path on the public Vercel Blob store, while guide pages stay served", () => {
  const BLOB_ORIGIN = "https://iaomubpshw77mzxr.public.blob.vercel-storage.com";

  for (const path of [
    "/guides/run-codex-in-the-cloud/decide.png",
    "/guides/run-codex-in-the-cloud/todo.jpeg",
    "/guides/run-codex-in-the-cloud/clip.webm",
  ]) {
    expect(servedBy(path), path).toEqual({ status: 308, location: `${BLOB_ORIGIN}${path}` });
  }

  expect(servedFile("/guides")).toBe("/guides.html");
  expect(servedFile("/guides/run-codex-in-the-cloud")).toBe("/guides/run-codex-in-the-cloud.html");
});

test("a removed guide's address and its Markdown copy's redirect to the docs page on its subject", () => {
  for (const [slug, location] of [
    ["how-vespin-isolates-coding-agents", "/docs/cloud-environment"],
    ["where-vespin-agents-run", "/docs/machines"],
    ["how-the-vespin-inbox-works", "/docs/inbox"],
  ] as const) {
    for (const path of [`/guides/${slug}`, `/guides/${slug}/`]) {
      expect(servedBy(path), path).toEqual({ status: 308, location });
    }

    expect(servedBy(`/guides/${slug}.md`), slug).toEqual({
      status: 308,
      location: `${location}.md`,
    });
  }
});
