import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { personalWorkspace } from "@repo/database/schemas/personal-workspace";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { noDatabase } from "@repo/database/testing/no-database";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { DateTime, Effect } from "effect";
import { TestClock } from "effect/testing";
import { PRODUCT_EVENT, type WireValue } from "../core.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import type { PosthogBatch } from "../providers/posthog.js";
import { type EventsOptions, recordEvents } from "./events.js";

const NOW = Date.parse("2026-08-19T12:00:00.000Z");
const PROJECT_KEY = "phc_project";

const LAUNCH = {
  name: PRODUCT_EVENT.APP_LAUNCH,
  at: NOW - 30_000,
  properties: { app_version: "0.2.0" },
};

interface Forwarded {
  url: string;
  body: PosthogBatch;
}

function upstream(status = 200) {
  const forwarded: Forwarded[] = [];

  const layer = fakeHttpClientLayer((url, init) => {
    // SAFETY: the body is the batch document this endpoint just serialized.
    const body = JSON.parse(String(init.body)) as PosthogBatch;
    forwarded.push({ url, body });

    return new Response("{}", { status });
  });

  return { layer, forwarded };
}

function options(overrides: Partial<EventsOptions> = {}): EventsOptions {
  return { projectApiKey: PROJECT_KEY, ...overrides };
}

function post(
  userId: string,
  batch: WireValue,
  posthog: ReturnType<typeof upstream>,
  overrides: Partial<EventsOptions> = {},
) {
  return Effect.provide(postOverDatabase(userId, batch, posthog, overrides), noDatabase);
}

function postOverDatabase(
  userId: string,
  batch: WireValue,
  posthog: ReturnType<typeof upstream>,
  overrides: Partial<EventsOptions> = {},
) {
  return Effect.gen(function* () {
    yield* TestClock.setTime(NOW);

    return yield* Effect.provide(recordEvents(userId, batch, options(overrides)), posthog.layer);
  });
}

const openAccount = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );
  const personal = yield* openWorkspace(userId);
  const now = yield* DateTime.nowAsDate;
  yield* Database.use((db) =>
    db.insert(personalWorkspace).values({ userId, organizationId: personal, createdAt: now }),
  );

  return { userId, personal };
});

const groupsOfBatchFrom = (userId: string) =>
  Effect.gen(function* () {
    const posthog = upstream();
    yield* postOverDatabase(userId, { events: [LAUNCH, LAUNCH] }, posthog);

    return (posthog.forwarded[0]?.body.batch ?? []).map((item) => item.properties.$groups);
  });

it.effect("an older build's retired event names are skipped and its live events still land", () =>
  Effect.gen(function* () {
    const retired = { name: "session:observe", at: NOW - 30_000, properties: { session_count: 1 } };
    const posthog = upstream();
    assert.deepEqual(yield* post("user-retired", { events: [retired, LAUNCH] }, posthog), {
      accepted: 1,
    });
    assert.deepEqual(
      posthog.forwarded.flatMap((sent) => sent.body.batch.map((item) => item.event)),
      [PRODUCT_EVENT.APP_LAUNCH],
    );

    assert.deepEqual(yield* post("user-retired", { events: [retired] }, posthog), {
      accepted: 0,
    });
    assert.equal(posthog.forwarded.length, 1);

    assert.deepEqual(
      yield* Effect.flip(
        post("user-retired", { events: [{ ...LAUNCH, name: "app:lunch" }, LAUNCH] }, posthog),
      ),
      HOSTED_REFUSAL.INVALID_REQUEST,
    );
    assert.equal(posthog.forwarded.length, 1);
  }),
);

it.effect(
  "every forwarded event names the deployment and the build its batch came from, and an older build's batch still lands",
  () =>
    Effect.gen(function* () {
      const signIn = { name: PRODUCT_EVENT.ACCOUNT_SIGN_IN, at: NOW - 10_000, properties: {} };

      const current = upstream();
      yield* post(
        "user-stamp",
        { events: [signIn], build: { app_version: "0.18.0", packaged: false } },
        current,
        { deployment: "preview" },
      );
      const [currentEvent] = current.forwarded[0]?.body.batch ?? [];
      assert.equal(currentEvent?.properties.environment, "preview");
      assert.equal(currentEvent?.properties.app_version, "0.18.0");
      assert.equal(currentEvent?.properties.packaged, false);

      const older = upstream();
      assert.deepEqual(yield* post("user-stamp", { events: [signIn] }, older), { accepted: 1 });
      const [olderEvent] = older.forwarded[0]?.body.batch ?? [];
      assert.equal(olderEvent?.properties.environment, "development");
      assert.equal(olderEvent?.properties.app_version, undefined);
      assert.equal(olderEvent?.properties.packaged, undefined);
    }),
);

it.layer(getTestDB())("the workspace a batch is filed under", (it) => {
  it.effect(
    "a member of one shared workspace is filed under it, a solo account under its personal one, and a member of two under none, whatever the batch names",
    () =>
      Effect.gen(function* () {
        const solo = yield* openAccount;
        assert.deepEqual(yield* groupsOfBatchFrom(solo.userId), [
          { workspace: solo.personal },
          { workspace: solo.personal },
        ]);

        const owner = yield* openAccount;
        const team = yield* openWorkspace(owner.userId);
        const member = yield* openAccount;
        yield* joinWorkspace(team, member.userId);
        assert.deepEqual(yield* groupsOfBatchFrom(member.userId), [
          { workspace: team },
          { workspace: team },
        ]);

        const otherTeam = yield* openWorkspace(owner.userId);
        yield* joinWorkspace(otherTeam, member.userId);
        const posthog = upstream();
        yield* postOverDatabase(
          member.userId,
          { events: [LAUNCH], build: { workspace: solo.personal } },
          posthog,
        );
        assert.deepEqual(
          (posthog.forwarded[0]?.body.batch ?? []).map((item) => item.properties.$groups),
          [undefined],
        );
      }),
  );
});
