import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Option, Tracer } from "effect";
import { providerFetch, providerRequestsTraced } from "./provider-requests.js";

const API = "https://api.provider.test";

it.effect(
  "a provider call's requests become spans under it, named by path with no id or query",
  () =>
    Effect.gen(function* () {
      const spans: Tracer.NativeSpan[] = [];

      const recording = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options);
          spans.push(span);

          return span;
        },
      });

      const fetched = providerFetch(
        async () => Response.json({ state: "running", phase: "placed", token: "secret" }),
        {
          readsBody: (path) => path.startsWith("/v1/operations/"),
          attributesOf: () => ({ "provider.state": "running" }),
        },
      );

      yield* Effect.gen(function* () {
        const traced = yield* providerRequestsTraced;
        yield* Effect.promise(() =>
          traced(async () => {
            await fetched(`${API}/v1/machines?metadata=sessionId%3Dabc`, { method: "POST" });
            await fetched(`${API}/v1/operations/op_9f2c41`);
            await fetched(`${API}/v1/machines/m_8d1e/exec`, { method: "POST" });
          }),
        );
      }).pipe(Effect.withSpan("web/sandboxCreate"), Effect.withTracer(recording));
      yield* Effect.promise(() => fetched(`${API}/v1/machines/m_8d1e`));

      const call = spans.find((span) => span.name === "web/sandboxCreate");

      assert.deepEqual(
        spans.flatMap((span) =>
          span === call
            ? []
            : [
                {
                  under: Option.contains(span.parent, call),
                  ended: span.status._tag,
                  attributes: Object.fromEntries(span.attributes),
                },
              ],
        ),
        [
          {
            under: true,
            ended: "Ended",
            attributes: {
              "http.request.method": "POST",
              "url.path": "/v1/machines",
              "http.response.status_code": 200,
            },
          },
          {
            under: true,
            ended: "Ended",
            attributes: {
              "http.request.method": "GET",
              "url.path": "/v1/operations/{id}",
              "http.response.status_code": 200,
              "provider.state": "running",
            },
          },
          {
            under: true,
            ended: "Ended",
            attributes: {
              "http.request.method": "POST",
              "url.path": "/v1/machines/{id}/exec",
              "http.response.status_code": 200,
            },
          },
        ],
      );
    }),
);
