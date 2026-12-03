import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { HOSTS_READ, type HostLiveRow, type HostsLiveAnswer } from "@repo/features/host-live";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { entityPool, fieldKind } from "@repo/sync";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { followLiveRead } from "./live-read-follow.js";

/**
 * A read in delta mode followed into the pool by sync id: first asked
 * whole, then past the id each answer names, an answer past it taking only
 * what it carries, every row it held standing, and a whole one taking every
 * key it holds.
 */

/** A host as the service answers it. */
function host(id: string): HostLiveRow {
  return { id, name: id, platform: "linux", machineId: null, model: null, update: null };
}

/** The hosts as the service answers them at `next`, past `past` where it names one. */
function answered(
  rows: readonly HostLiveRow[],
  sync: { readonly next: string; readonly past?: string },
): HostsLiveAnswer {
  return {
    url: LIVE_POLL_URL,
    installScriptUrl: "https://app.test/install.sh",
    queries: {
      hosts: {
        capability: LIVE_POLL_URL,
        queryFingerprint: LIVE_POLL_URL,
        expiresAt: 0,
        rows,
        sync,
      },
    },
  };
}

it.effect(
  "an answer past the sync id that moved nothing leaves every host standing, and a whole one lets go a host it leaves out",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();

      // The service answers the hosts whole, then past that id with nothing moved, then whole again once a host was removed, then holds.
      const answers = [
        answered([host("a"), host("b")], { next: "10" }),
        answered([], { past: "10", next: "11" }),
        answered([host("a")], { next: "12" }),
      ];

      const asked: (string | undefined)[] = [];
      const drawn: (readonly string[])[] = [];

      const following = yield* Effect.forkChild(
        followLiveRead(
          {
            seal: (_poll, _after, sync) => {
              asked.push(sync);
              const answer = answers.shift();

              return answer === undefined ? Effect.never : Effect.succeed(answer);
            },
            declared: HOSTS_READ,
            part: "hosts",
            pool,
            kind: fieldKind((row: HostLiveRow) => row.id),
            endsFollow: () => false,
            draw: (rows) => rows.map((row) => row.id).toSorted(),
          },
          {
            answered: (rows) => {
              drawn.push(rows);
            },
            unanswered: () => undefined,
            retried: () => undefined,
            rows: () => drawn.at(-1),
            redrawn: () => undefined,
            refused: () => undefined,
            kept: () => false,
          },
        ),
      );

      for (let poll = 0; poll < 3; poll += 1) yield* TestClock.adjust(Duration.seconds(1));
      assert.deepEqual(asked, ["", "10", "11", "12"]);
      assert.deepEqual(drawn.at(0), ["a", "b"]);
      assert.ok(
        drawn.slice(0, -1).every((ids) => ids.length === 2),
        "nothing moved, nothing let go",
      );
      assert.deepEqual(drawn.at(-1), ["a"]);
      yield* Fiber.interrupt(following);
    }),
);
