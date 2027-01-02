import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { askHosted, hostedClient } from "@repo/features/hosted-link";
import {
  SENTRY_HOST_SPAN,
  sendTraceHeaders,
  sentrySendSpansLayer,
} from "@repo/features/sentry-tracing";
import { HTTP_STATUS, recordingHttpClient } from "@repo/wire/testing";
import * as Sentry from "@sentry/core";
import { ServerRuntimeClient } from "@sentry/core/server";
import { Effect } from "effect";
import { WINDOW_SURFACE_ACT_KIND } from "../contract/index.js";
import { type ActSender, actPortFor } from "./base.js";
import { testActPort } from "./testing.js";

const PANEL: ActSender = { sender: Symbol("panel"), panel: true };

const TRACE_ID = "771a43a4192642f0b136d5159a501700";

const PRESS_SPAN_ID = "b7ad6b7169203331";

const KIND = WINDOW_SURFACE_ACT_KIND.WINDOW_FOCUS_PANEL;

const sentryRecording = Effect.acquireRelease(
  Effect.sync(() => {
    const ended: ReturnType<typeof Sentry.spanToJSON>[] = [];

    const client = new ServerRuntimeClient({
      dsn: "https://key@sentry.test/1",
      integrations: [],
      stackParser: () => [],
      transport: () => ({ send: async () => ({}), flush: async () => true }),
      tracesSampler: ({ inheritOrSampleWith }) => inheritOrSampleWith(0),
    });

    client.on("spanEnd", (span) => ended.push(Sentry.spanToJSON(span)));
    Sentry.getCurrentScope().setClient(client);

    return ended;
  }),
  () => Effect.sync(() => Sentry.getCurrentScope().setClient(undefined)),
);

it.effect(
  "a traced act and the request it makes are spans of the press's trace, each under the one before it, and the request names its own",
  () =>
    Effect.gen(function* () {
      const ended = yield* sentryRecording;

      const http = recordingHttpClient(
        () => new Response("", { status: HTTP_STATUS.SERVER_ERROR }),
      );

      const hosted = hostedClient({
        baseUrl: "https://app.test/",
        credential: { authorization: () => Effect.succeed("Bearer token-1") },
      });

      const port = testActPort(
        {
          [KIND]: actPortFor()[KIND].effect(function* () {
            yield* Effect.ignore(
              Effect.provide(askHosted(hosted.models.list, undefined), http.layer),
            );
          }),
        },
        yield* Effect.context<never>(),
      );

      yield* Effect.addFinalizer(() => Effect.sync(() => port.close()));

      const headers = sendTraceHeaders({ sentryTrace: `${TRACE_ID}-${PRESS_SPAN_ID}-1` });
      yield* Effect.promise(() => port.as(PANEL, { headers })[KIND]());

      const [ask, act] = ended;

      assert.deepEqual(
        ended.map(({ name, trace_id, parent_span_id, status }) => ({
          name,
          trace_id,
          parent_span_id,
          failed: status === "error",
        })),
        [
          {
            name: SENTRY_HOST_SPAN.ASK,
            trace_id: TRACE_ID,
            parent_span_id: act?.span_id,
            failed: true,
          },
          {
            name: SENTRY_HOST_SPAN.ACT,
            trace_id: TRACE_ID,
            parent_span_id: PRESS_SPAN_ID,
            failed: false,
          },
        ],
      );
      assert.equal(http.requests[0]?.headers.get("sentry-trace"), `${TRACE_ID}-${ask?.span_id}-1`);
    }).pipe(Effect.scoped, Effect.provide(sentrySendSpansLayer(Sentry))),
);
