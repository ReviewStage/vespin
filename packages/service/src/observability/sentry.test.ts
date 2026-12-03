import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import * as Sentry from "@sentry/effect";
import { Effect, Layer, Logger } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import { sentryLogger } from "./sentry.js";

/**
 * The deployment's Sentry at its own boundary, its transport
 * (`testing/sentry-transport.ts`): nothing reaches the network, and each test
 * asserts the envelope items Sentry would have received.
 */

it.effect(
  "a presigned Blob URL an error or a log line quotes leaves naming its object, its grant redacted",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      // Note that the grant is built rather than written, because an event carries the source lines around its throw.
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
  "a span that carries what a model was handed or answered leaves without it, and with the rest",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      // Note that the span is written as the retired runtime wrote its own agent spans, by its trace policy rather than Sentry's.
      yield* Effect.void.pipe(
        Effect.withSpan("chat claude", {
          attributes: {
            "gen_ai.request.model": "fixture-slate",
            "gen_ai.system_instructions": "fixture-amber",
            "gen_ai.input.messages": "fixture-cobalt",
            "gen_ai.tool.call.result": "fixture-ochre",
            "gen_ai.output.messages": "fixture-umber",
          },
        }),
        Effect.provide(sentry.layer),
      );
      const spans = sentOfType(sentry.sent, "span").map((item) => item.text);
      const sent = (words: string) => spans.some((text) => text.includes(words));
      assert.deepEqual(
        ["slate", "amber", "cobalt", "ochre", "umber"].filter((words) => sent(`fixture-${words}`)),
        ["slate"],
      );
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
        // Note that the request is attached as Sentry's HTTP and request-data integrations attach the one a web function answers.
        yield* Effect.sync(() => {
          Sentry.addIntegration(Sentry.requestDataIntegration());
          Sentry.getIsolationScope().setSDKProcessingMetadata({
            normalizedRequest: { url: callback, query_string: "code=fixture-oauth-code" },
          });
          Sentry.addBreadcrumb({ category: "http", data: { url: callback } });
        });
        yield* Effect.exit(Effect.withErrorReporting(Effect.fail(new TypeError("refused"))));
      }).pipe(Effect.provide(sentry.layer));
      // Note that the request and the breadcrumbs are read apart, because the event's context lines quote this file.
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
