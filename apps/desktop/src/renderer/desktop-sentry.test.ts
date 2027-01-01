// @vitest-environment jsdom

import assert from "node:assert/strict";
import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import { getClient } from "@sentry/electron/renderer";
import { afterEach, test, vi } from "vitest";
import { startDesktopSentry } from "./desktop-sentry";

const SAMPLED_TRACE = /^[0-9a-f]{32}-[0-9a-f]{16}-1$/u;

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a send before Sentry loads carries a sampled trace of its own", async () => {
  const sentry = startDesktopSentry();
  const send = () => sentry.traceSend(SENTRY_SEND_SPAN.AGENT_SEND, async (trace) => trace);

  const first = await send();
  const second = await send();

  assert.match(first?.sentryTrace ?? "", SAMPLED_TRACE);
  assert.match(second?.sentryTrace ?? "", SAMPLED_TRACE);
  assert.notEqual(first?.sentryTrace, second?.sentryTrace);
});

test("only Vespin's API is sent trace headers", async () => {
  const traced = new Map<string, boolean>();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    traced.set(url, new Headers(init?.headers).has("sentry-trace"));

    return new Response("{}");
  });
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      static readonly supportedEntryTypes: readonly string[] = [];
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    },
  );

  const sentry = startDesktopSentry();
  sentry.load();
  await sentry.settled;
  assert.ok(getClient());

  const api = "https://vespin.dev/api/tasks";
  const proxied = "https://vespin.dev/k7x2/e";
  const lookalike = "https://vespin.dev.third-party.test/api/tasks";
  const thirdParty = "https://third-party.test/?from=https://vespin.dev/api/tasks";

  for (const url of [api, proxied, lookalike, thirdParty]) await fetch(url);

  assert.deepEqual(
    [api, proxied, lookalike, thirdParty].map((url) => traced.get(url)),
    [true, false, false, false],
  );
});
