import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import type { WireRecord } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect } from "effect";
import { recordEvents } from "./events.js";

const EVENTS = [
  {
    name: PRODUCT_EVENT.APP_LAUNCH,
    at: Date.parse("2026-08-19T12:00:00.000Z"),
    properties: { app_version: "0.2.0" },
  },
];

const postedFor = (userId: string, said: WireRecord = {}) =>
  Effect.gen(function* () {
    const posted: string[] = [];

    const posthog = fakeHttpClientLayer((_url, init) => {
      posted.push(String(init.body));

      return new Response("{}");
    });

    const answer = yield* recordEvents(
      userId,
      { events: EVENTS, ...said },
      { projectApiKey: "phc_project" },
    ).pipe(Effect.provide(posthog));

    assert.deepEqual(answer, { accepted: 1 });
    assert.equal(posted.length, 1);

    return JSON.parse(posted[0] ?? "{}").batch[0].properties;
  });

it.layer(getTestDB())("the workspace a batch is counted for", (it) => {
  it.effect("a member of several workspaces is counted in the one the client names", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const first = yield* openWorkspace(userId);
      const second = yield* openWorkspace(userId);

      for (const workspaceId of [first, second]) {
        const { $groups } = yield* postedFor(userId, { workspaceId });
        assert.deepEqual($groups, { workspace: workspaceId });
      }
    }),
  );

  it.effect(
    "a client that names none is counted in its only workspace, or in none of several",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const only = yield* openWorkspace(userId);
        assert.deepEqual((yield* postedFor(userId)).$groups, { workspace: only });

        yield* openWorkspace(userId);
        assert.equal((yield* postedFor(userId)).$groups, undefined);
      }),
  );

  it.effect("another user cannot count events in a workspace they are not in", () =>
    Effect.gen(function* () {
      const theirs = yield* openWorkspace(yield* openAccount);
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);

      const properties = yield* postedFor(stranger, { workspaceId: theirs });
      assert.equal(properties.$groups, undefined);
      assert.ok(!JSON.stringify(properties).includes(theirs));
    }),
  );

  it.effect("the machine a batch names reaches PostHog", () =>
    Effect.gen(function* () {
      const build = { os: "darwin", os_arch: "arm64" };
      const { os, os_arch } = yield* postedFor(yield* openAccount, { build });
      assert.deepEqual({ os, os_arch }, build);
    }),
  );
});
