// @vitest-environment jsdom
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CaptureResult, PostHog } from "posthog-js";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { sanitizeAnalyticsUrls, scrubStoredFirstVisit } from "../src/analytics";

const SIGN_IN_URL =
  "https://vespin.dev/sign-in.html?state=github.abc&code_challenge=xyz&redirect_uri=luke%3A%2F%2Fauth&expires_at=1700000000&signature=deadbeef";

const INVITATION_URL = "https://vespin.dev/accept-invitation?id=inv_123&email=ada%40example.com";

const AUTH_CODE = "c".repeat(64);
const LANDING_WITH_CODE = `/?code=${AUTH_CODE}&state=s1&utm_source=hn`;
const PROJECT_KEY = "phc_site_analytics_test";

const RECORDING_FLUSH_MS = 5_000;

const FLAGS_DEBOUNCE_MS = 1_000;

const RRWEB_META = 4;

const RRWEB_CUSTOM = 5;

const EVERYTHING_ON = {
  autocaptureExceptions: true,
  sessionRecording: {
    endpoint: "/s/",
    consoleLogRecordingEnabled: true,
    networkPayloadCapture: { recordBody: true, recordHeaders: true, capturePerformance: true },
  },
  capturePerformance: { network_timing: true, web_vitals: true },
  conversations: { enabled: true, token: "conversations-token" },
  logs: { captureConsoleLogs: true },
  surveys: true,
  productTours: true,
  heatmaps: true,
  captureDeadClicks: true,
  hasFeatureFlags: true,
} as const;

const flagRequests: string[] = [];
const captured: CaptureResult[] = [];
let posthog: PostHog;

const compressionStream = globalThis.CompressionStream;

function requestedScripts(): string[] {
  return [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map(
    (script) => new URL(script.src).pathname.split("/").at(-1) ?? "",
  );
}

async function flagRequestBody(body: BodyInit | null | undefined): Promise<string> {
  const posted = await new Response(body).text();
  const packed = new URLSearchParams(posted).get("data");

  return packed === null ? posted : Buffer.from(packed, "base64").toString("utf8");
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubEnv("VITE_POSTHOG_PROJECT_API_KEY", PROJECT_KEY);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), window.location.href);

    if (pathname === "/k7x2/flags/") flagRequests.push(await flagRequestBody(init?.body));

    return new Response("{}", { status: 200 });
  });
  window.history.replaceState(null, "", LANDING_WITH_CODE);
  document.body.innerHTML = "<main><h1>Vespin</h1></main>";
  Reflect.set(window, "_POSTHOG_REMOTE_CONFIG", { [PROJECT_KEY]: { config: EVERYTHING_ON } });
  Reflect.deleteProperty(globalThis, "CompressionStream");
  vi.resetModules();
  await import("posthog-js/dist/lazy-recorder");
  posthog = (await import("posthog-js")).default;
  posthog.on("eventCaptured", (event: CaptureResult) => captured.push(event));
  const { startSiteAnalytics, completeSiteSignIn } = await import("../src/analytics");
  startSiteAnalytics();
  await vi.waitFor(() => assert.ok(captured.some((event) => event.event === "$pageview")));
  document.querySelector("h1")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await vi.advanceTimersByTimeAsync(RECORDING_FLUSH_MS);
  await completeSiteSignIn(
    Promise.resolve({ session: { id: "session-1" }, user: { id: "user-1" } }),
  );
  await vi.advanceTimersByTimeAsync(FLAGS_DEBOUNCE_MS);
});

afterAll(() => {
  Reflect.set(globalThis, "CompressionStream", compressionStream);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test.each([
  { page: "a sign-in", address: SIGN_IN_URL, path: "https://vespin.dev/sign-in.html" },
  {
    page: "an invitation",
    address: INVITATION_URL,
    path: "https://vespin.dev/accept-invitation",
  },
])("$page address keeps its path and drops its whole query", ({ address, path }) => {
  const clean = sanitizeAnalyticsUrls({ $current_url: address });
  assert.equal(clean.$current_url, path);
});

test("any page's address loses its credential parameters and keeps the rest", () => {
  const credentials =
    "code=a&state=b&sig=c&signature=d&token=e&access_token=f&id_token=g&refresh_token=h&error=i&error_description=j&code_challenge=k&code_verifier=l";

  const clean = sanitizeAnalyticsUrls({
    $current_url: `https://vespin.dev/?${credentials}&utm_source=hn&ref=launch`,
    $set_once: { $initial_current_url: `https://vespin.dev/about.html?code=${AUTH_CODE}` },
  });

  assert.equal(clean.$current_url, "https://vespin.dev/?utm_source=hn&ref=launch");
  assert.equal(clean.$set_once.$initial_current_url, "https://vespin.dev/about.html");
});

test("a credential in a fragment written as parameters is taken out too", () => {
  const clean = sanitizeAnalyticsUrls({
    $current_url: "https://vespin.dev/#access_token=secret&token_type=bearer",
    $referrer: "https://vespin.dev/changelog.html#code",
  });

  assert.equal(clean.$current_url, "https://vespin.dev/#token_type=bearer");
  assert.equal(clean.$referrer, "https://vespin.dev/changelog.html#code");
});

test("landing on the home page with a code sends no event that carries it", () => {
  const pageview = captured.find((event) => event.event === "$pageview");
  assert.ok(pageview, "the landing page view was captured");
  expect(pageview.properties.$current_url).toBe("http://localhost:3000/?utm_source=hn");
  expect(pageview.properties.$session_entry_url).toBe("http://localhost:3000/?utm_source=hn");
  const identify = captured.find((event) => event.event === "$identify");
  expect(identify?.$set_once?.$initial_current_url).toBe("http://localhost:3000/?utm_source=hn");
  expect(JSON.stringify(captured)).not.toContain(AUTH_CODE);
});

test("flags are asked for the visitor and then the member, without the landing page's code", () => {
  expect(flagRequests.length).toBeGreaterThan(0);
  expect(JSON.parse(flagRequests.at(-1) ?? "")).toMatchObject({ distinct_id: "user-1" });
  expect(flagRequests.join()).toContain("$initial_current_url");
  expect(flagRequests.join()).not.toContain(AUTH_CODE);
  expect(flagRequests.join()).not.toContain("state=s1");
});

test("a sign-in page's flag request leaves out the state inside its return address", async () => {
  const state = "e".repeat(64);
  const signIn = new URLSearchParams({ return: `/api/integrations/begin?state=${state}` });
  window.history.replaceState(null, "", `/sign-in?${signIn}`);
  posthog.unregister("$initial_person_info");
  posthog.capture("$pageview");
  flagRequests.length = 0;
  posthog.reloadFeatureFlags();
  await vi.advanceTimersByTimeAsync(FLAGS_DEBOUNCE_MS);
  window.history.replaceState(null, "", LANDING_WITH_CODE);
  expect(flagRequests.join()).toContain('"$initial_current_url":"http://localhost:3000/sign-in');
  expect(flagRequests.join()).not.toContain(state);
});

test.each(["sign-in", "consent", "desktop-session", "accept-invitation"])(
  "the %s page hands the next page its origin alone as referrer, which a flag request carries unmasked",
  (name) => {
    const html = readFileSync(join(import.meta.dirname, "..", `${name}.html`), "utf8");
    expect(html).toContain('<meta name="referrer" content="strict-origin" />');
  },
);

test("a first visit stored before addresses were masked is scrubbed before its flags are asked for", async () => {
  const code = "d".repeat(64);
  const landing = `https://vespin.dev/?code=${code}&utm_source=hn`;
  posthog.register({ $initial_person_info: { r: "$direct", u: landing } });
  scrubStoredFirstVisit(posthog);
  flagRequests.length = 0;
  posthog.reloadFeatureFlags();
  await vi.advanceTimersByTimeAsync(FLAGS_DEBOUNCE_MS);
  expect(flagRequests.join()).toContain(
    '"$initial_current_url":"https://vespin.dev/?utm_source=hn"',
  );
  expect(flagRequests.join()).not.toContain(code);
});

function recorded(): { type: number; data: { href?: string; tag?: string; payload?: unknown } }[] {
  return captured
    .filter((event) => event.event === "$snapshot")
    .flatMap((event) => event.properties.$snapshot_data);
}

test("the recording's page address loses the code too", () => {
  const meta = recorded().find((event) => event.type === RRWEB_META);
  assert.ok(meta, "the recorder sent the page's address");
  expect(meta.data.href).toBe("http://localhost:3000/?utm_source=hn");
  expect(JSON.stringify(captured)).not.toContain(AUTH_CODE);
});

test("a recording carries no console, network, or timing, whatever the project says", () => {
  const options = recorded().find(
    (event) => event.type === RRWEB_CUSTOM && event.data.tag === "$session_options",
  );

  assert.ok(options, "the recorder sent its options");
  expect(options.data.payload).toMatchObject({ activePlugins: [] });
});

test("a project that switches everything on loads nothing the privacy notice leaves out", () => {
  expect(requestedScripts()).toEqual([]);
  expect(captured.map((event) => event.event)).not.toContain("$conversations_loaded");
});
