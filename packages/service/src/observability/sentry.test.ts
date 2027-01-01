import assert from "node:assert/strict";
import { afterEach, expect, it, vi } from "@effect/vitest";
import * as Sentry from "@sentry/effect";
import { Effect, Fiber, Layer, Logger } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { sentMetrics } from "../testing/sent-metrics.js";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import {
  routeNamedSpans,
  sentryCronCheckIns,
  sentryLogger,
  sentryOptions,
  sentryReportedFetch,
} from "./sentry.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

it.effect(
  "a presigned Blob URL an error or a log line quotes leaves naming its object, its grant redacted",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const grant = ["never", "reported"].join("-");
      const url = `https://store.private.blob.vercel-storage.com/attachments/7f0c?vercel-blob-delegation=${grant}&vercel-blob-signature=${grant}`;

      yield* Effect.gen(function* () {
        yield* Effect.logWarning(`the read of ${url} failed`);
        yield* Effect.exit(Effect.withErrorReporting(Effect.fail(new TypeError(`fetch ${url}`))));
      }).pipe(Effect.provide(Logger.layer([sentryLogger])), Effect.provide(sentry.layer));

      const sent = [...sentOfType(sentry.sent, "event"), ...sentOfType(sentry.sent, "log")].map(
        (item) => item.text,
      );

      assert.equal(sent.length, 2);
      assert.ok(sent.every((text) => text.includes("/attachments/7f0c")));
      assert.ok(sent.every((text) => !text.includes(grant)));
    }),
);

it.effect(
  "a request's address reaches Sentry with its query's values and its credentials redacted",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const workspace = "1b480a3c-828f-4dee-b9e3-444eafa20fe3";
      const invite = "fixture".repeat(6);
      yield* Effect.gen(function* () {
        const context = yield* Effect.context<never>();

        const { handler, dispose } = HttpRouter.toWebHandler(
          Layer.mergeAll(
            HttpRouter.add("GET", "/api/auth/callback/:provider", HttpServerResponse.text("in")),
            HttpRouter.add(
              "GET",
              "/api/workspaces/:id/invites/:invite",
              HttpServerResponse.text("in"),
            ),
          ),
          { disableLogger: true },
        );

        for (const address of [
          `https://app.test/api/auth/callback/github?code=fixture-oauth-code&state=fixture-oauth-state&${invite}=1`,
          `https://app.test/api/workspaces/${workspace}/invites/${invite}`,
        ]) {
          yield* Effect.promise(() => handler(new Request(address), context));
        }

        yield* Effect.promise(() => dispose());
      }).pipe(Effect.provide(sentry.layer));
      const spans = sentOfType(sentry.sent, "span").map((item) => item.text);
      const sent = (words: string) => spans.some((text) => text.includes(words));
      assert.ok(
        sent("/api/auth/callback/github?code=[redacted]&state=[redacted]&[redacted]=[redacted]"),
      );
      assert.ok(sent(`/api/workspaces/${workspace}/invites/[redacted]`));
      assert.ok(!sent("fixture-oauth") && !sent(invite));
    }),
);

it.effect(
  "an error reaches Sentry with its request's and its breadcrumbs' addresses redacted",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const callback = "https://app.test/api/auth/callback/github?code=fixture-oauth-code";
      yield* Effect.gen(function* () {
        yield* Effect.sync(() => {
          Sentry.addIntegration(Sentry.requestDataIntegration());
          Sentry.getIsolationScope().setSDKProcessingMetadata({
            normalizedRequest: { url: callback, query_string: "code=fixture-oauth-code" },
          });
          Sentry.addBreadcrumb({ category: "http", data: { url: callback } });
        });
        yield* Effect.exit(Effect.withErrorReporting(Effect.fail(new TypeError("refused"))));
      }).pipe(Effect.provide(sentry.layer));
      const [event] = sentOfType(sentry.sent, "event").map((item) => item.text);
      const { request, breadcrumbs } = JSON.parse(event ?? "{}");
      assert.deepEqual(
        { request: [request.url, request.query_string], breadcrumb: breadcrumbs[0].data.url },
        {
          request: ["https://app.test/api/auth/callback/github?code=[redacted]", "code=[redacted]"],
          breadcrumb: "https://app.test/api/auth/callback/github?code=[redacted]",
        },
      );
    }),
);

function sampled(name: string, parentSampled?: boolean): number | boolean {
  const sampler = sentryOptions().tracesSampler;

  if (sampler === undefined) throw new Error("expected tracesSampler");

  return sampler({
    name,
    attributes: {},
    ...(parentSampled === undefined ? undefined : { parentSampled }),
    inheritOrSampleWith: (fallback) =>
      parentSampled === undefined ? fallback : parentSampled ? 1 : 0,
  });
}

it("tracesSampler keeps send roots at 100%, down-samples polling/webhook/queue roots to 0.1%, and defaults to 1% with parent inheritance", () => {
  for (const name of [
    "agents.start",
    "agents.startFrom",
    "tasks.create",
    "messages.send",
    "messages.queue",
    "web/startAgent",
    "web/steerAgent",
    "web/queueDelivery/slack-inbound",
  ]) {
    expect(sampled(name)).toBe(1);
    expect(sampled(name, false)).toBe(1);
  }

  for (const name of [
    "live.agentTranscript",
    "live.tasks",
    "live.inboxItems",
    "POST /api/github/webhook",
    "web/githubWebhookEndpoint",
    "web/githubDeliveryReads",
    "web/consumeDueCheckMessage",
    "web/queueDelivery/github-delivery-reads",
    "web/queueDelivery/due-checks",
  ]) {
    expect(sampled(name)).toBe(0.001);
    expect(sampled(name, true)).toBe(0.001);
    expect(sampled(name, false)).toBe(0.001);
  }

  for (const name of ["tasks.list", "POST", "web/consumeTurnDelivery"]) {
    expect(sampled(name)).toBe(0.01);
    expect(sampled(name, true)).toBe(1);
    expect(sampled(name, false)).toBe(0);
  }
});

it.effect(
  "an HTTP span is named by its method and the route it matched, never by its address",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const id = "1b480a3c-828f-4dee-b9e3-444eafa20fe3";
      const answer = HttpServerResponse.text("ok");

      yield* Effect.gen(function* () {
        const context = yield* Effect.context<never>();

        const { handler, dispose } = HttpRouter.toWebHandler(
          Layer.mergeAll(
            HttpRouter.add("*", "/api/github/webhook", answer),
            HttpRouter.add(
              "*",
              "/api/automations/webhook",
              Effect.withSpan(Effect.succeed(answer), "child"),
            ),
            HttpRouter.add("*", "/api/tasks/:id/members/:email", answer),
            HttpRouter.add("*", "/api/sandbox/git-proxy/*", answer),
            HttpRouter.add("*", "*", HttpServerResponse.empty({ status: 404 })),
          ).pipe(Layer.provide(routeNamedSpans)),
          { disableLogger: true },
        );

        for (const [method, path] of [
          ["POST", "/api/github/webhook"],
          ["POST", `/api/automations/webhook?id=${id}&token=fixture-token`],
          ["GET", `/api/tasks/${id}/members/fixture@app.test?token=fixture-token`],
          ["GET", "/api/sandbox/git-proxy/fixture-owner/42.git/info/refs"],
          ["GET", `/api/unknown/${id}/42`],
        ] as const) {
          yield* Effect.promise(() =>
            handler(new Request(`https://app.test${path}`, { method }), context),
          );
        }

        yield* Effect.promise(() => dispose());
      }).pipe(Effect.provide(sentry.layer));

      const spans = sentOfType(sentry.sent, "span").flatMap((item) => sentItems(item.text));
      const requests = spans.filter(({ name }) => name !== "child");

      expect(requests.map(({ name }) => name)).toEqual([
        "POST /api/github/webhook",
        "POST /api/automations/webhook",
        "GET /api/tasks/:id/members/:email",
        "GET /api/sandbox/git-proxy/*",
        "GET *",
      ]);
      expect(requests.slice(1).map(({ attributes }) => attributes["sentry.op"]?.value)).toEqual(
        requests.slice(1).map(() => "http.server"),
      );
      expect(
        spans.find(({ name }) => name === "child")?.attributes["sentry.segment.name"]?.value,
      ).toBe("POST /api/automations/webhook");
    }),
);

interface SentAttributes {
  readonly name?: string;
  readonly body?: string;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

function sentItems(text: string): readonly SentAttributes[] {
  const parsed: { readonly items: readonly SentAttributes[] } = JSON.parse(text);

  return parsed.items;
}

it("the release is the deployed commit, and absent where none is named", () => {
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "0123abc");
  expect(sentryOptions().release).toBe("0123abc");

  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
  expect(sentryOptions()).not.toHaveProperty("release");
});

it.effect(
  "root spans and logs carry the region, and a cold start only until an instance's first request answers",
  () =>
    Effect.gen(function* () {
      vi.stubEnv("VERCEL_REGION", "iad1");
      const sentry = recordingSentry();

      yield* Effect.gen(function* () {
        const context = yield* Effect.context<never>();

        const overlapped = Promise.withResolvers<void>();

        const fetch = sentryReportedFetch(
          async (request) => {
            if (request.url.endsWith("/first")) await overlapped.promise;

            return Effect.runPromiseWith(context)(
              Effect.logInfo(new URL(request.url).pathname).pipe(
                Effect.withSpan("child"),
                Effect.withSpan(new URL(request.url).pathname),
                Effect.as(new Response("ok")),
              ),
            );
          },
          () => undefined,
        );

        const asked = (path: string) => fetch(new Request(`https://app.test${path}`));

        yield* Effect.promise(async () => {
          const first = asked("/first");
          await asked("/overlapping");
          overlapped.resolve();
          await first;
          await asked("/later");
        });
      }).pipe(Effect.provide(Logger.layer([sentryLogger])), Effect.provide(sentry.layer));

      const tags = (type: string) =>
        sentOfType(sentry.sent, type)
          .flatMap((item) => sentItems(item.text))
          .map(({ name, body, attributes }) => [
            name ?? body,
            attributes["vercel.region"]?.value,
            attributes["faas.coldstart"]?.value,
          ]);

      const requests = [
        ["/overlapping", "iad1", true],
        ["/first", "iad1", true],
        ["/later", "iad1", false],
      ];

      expect(tags("log")).toEqual(requests);
      expect(tags("span").filter(([name]) => name !== "child")).toEqual(requests);
      expect(tags("span").filter(([name]) => name === "child")).toEqual(
        requests.map(() => ["child", undefined, undefined]),
      );
    }),
);

it.effect("a metric leaves without model content and with its addresses redacted", () =>
  Effect.gen(function* () {
    const sentry = recordingSentry();

    yield* Effect.sync(() =>
      Sentry.metrics.count("app.fixture", 1, {
        attributes: {
          kind: "kept",
          "gen_ai.prompt": "fixture-prompt",
          "url.full": "https://app.test/callback?code=fixture-oauth-code",
        },
      }),
    ).pipe(Effect.provide(sentry.layer));

    const [metric] = sentOfType(sentry.sent, "trace_metric").flatMap((item) =>
      sentItems(item.text),
    );

    expect(metric?.attributes).toMatchObject({
      kind: { value: "kept" },
      "url.full": { value: "https://app.test/callback?code=[redacted]" },
    });
    expect(metric?.attributes).not.toHaveProperty(["gen_ai.prompt"]);
  }),
);

it.effect("a cron run reports how long it took under its slug and status", () =>
  Effect.gen(function* () {
    const sentry = recordingSentry();

    const monitor = sentryCronCheckIns({
      slug: "fixture-cron",
      crontab: "0 8 * * *",
      maxRuntimeMinutes: 5,
      checkInMarginMinutes: 5,
      failuresBeforeIssue: 1,
    });

    yield* Effect.gen(function* () {
      const run = yield* Effect.forkChild(monitor.run(Effect.sleep("1500 millis")));
      yield* TestClock.adjust("1500 millis");
      yield* Fiber.join(run);
    }).pipe(Effect.provide(sentry.layer));

    const [metric, ...others] = sentMetrics(sentry);

    expect(others).toEqual([]);
    expect(metric).toMatchObject({
      name: "app.cron.duration_ms",
      value: 1_500,
      unit: "millisecond",
      attributes: { slug: { value: "fixture-cron" }, status: { value: "ok" } },
    });
  }),
);
