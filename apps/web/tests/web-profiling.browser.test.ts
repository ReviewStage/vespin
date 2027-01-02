import { queryClient } from "@repo/panel/query-client";
import { getClient, type Span, spanToJSON, startInactiveSpan, uiProfiler } from "@sentry/browser";
import { Predicate } from "effect";
import { expect, test, vi } from "vitest";
import { initWebSentry } from "../src/app/web-sentry-sdk";

const BUILD = { dsn: "https://key@sentry.test/1", environment: "test", release: "test" };

const INTERACTION_OP = "ui.interaction.click";

const SCRIPT = `${location.origin}/assets/app.js`;

const PAGE = `${location.origin}/acme/inbox`;

class FixtureProfiler {
  stopped = false;

  async stop() {
    this.stopped = true;

    return {
      resources: [SCRIPT, `${PAGE}?access_token=never-sent#never-sent`],
      frames: [
        { name: "render", resourceId: 0, line: 1, column: 2 },
        { name: "boot", resourceId: 1, line: 3, column: 4 },
      ],
      stacks: [{ frameId: 0 }, { frameId: 1, parentId: 0 }],
      samples: [{ timestamp: performance.now(), stackId: 1 }],
    };
  }
}

test("a sampled tab in use sends Sentry a profile without its page's query, and names it on an interaction", async () => {
  vi.stubGlobal("Profiler", FixtureProfiler);
  const sampled = vi.spyOn(Math, "random").mockReturnValue(0.05);
  initWebSentry(BUILD, queryClient);
  sampled.mockRestore();

  const client = getClient();
  const chunks: unknown[] = [];
  client?.on("beforeEnvelope", ([, items]) => {
    for (const [header, chunk] of items) {
      if (header.type === "profile_chunk") chunks.push(chunk);
    }
  });
  let interaction: Span | undefined;
  client?.on("spanEnd", (span) => {
    if (spanToJSON(span).attributes["sentry.op"] === INTERACTION_OP) interaction = span;
  });

  startInactiveSpan({
    name: "fixture",
    op: INTERACTION_OP,
    parentSpan: null,
    forceTransaction: true,
  }).end();
  uiProfiler.stopProfiler();
  await vi.waitFor(() => expect(chunks).toHaveLength(1));

  const [chunk] = chunks;
  expect(chunk).toMatchObject({
    profile: {
      frames: [
        { function: "render", abs_path: SCRIPT, lineno: 1, colno: 2 },
        { function: "boot", lineno: 3, colno: 4 },
      ],
    },
  });
  expect(JSON.stringify(chunk)).toContain(PAGE);
  expect(JSON.stringify(chunk)).not.toContain("never-sent");
  expect(interaction && spanToJSON(interaction).attributes).toMatchObject({
    "sentry.profiler_id": Predicate.hasProperty(chunk, "profiler_id") ? chunk.profiler_id : "",
    "thread.name": "main",
  });
});
