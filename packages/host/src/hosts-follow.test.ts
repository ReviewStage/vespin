import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { HostLiveRow } from "@repo/features/host-live";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { entityPool } from "@repo/sync";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import type { AppHosts } from "./app-state.js";
import { heldHosts } from "./hosts-follow.js";
import { polledLive } from "./testing/polled-live.js";

const USER = "user-dana";
const INSTALL_SCRIPT = "https://vespin.dev/install/host.sh";

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

function host(id: string, name: string): HostLiveRow {
  return { id, name, platform: "linux", machineId: null, model: null, update: null };
}

it.effect(
  "the hosts are drawn with the install script address their first answer carried, through every later answer",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const told: AppHosts[] = [];
        const live = polledLive(["hosts"]);

        const besides = (answer: ReturnType<typeof live.first>) => ({
          ...answer,
          installScriptUrl: INSTALL_SCRIPT,
        });

        live.set({ hosts: [host("host-1", "build box")] });

        const hosts = yield* heldHosts({
          seal: (_userId, poll, after) =>
            poll ? Effect.map(live.poll(after), besides) : Effect.succeed(besides(live.first())),
          accountId: () => USER,
          gate: () => true,
          pool: yield* entityPool(),
          tell: (held) => {
            told.push(held);
          },
        });

        yield* hosts.open;
        yield* hosts.hold(USER);
        yield* settled;
        live.set({ hosts: [host("host-1", "build box"), host("host-2", "studio")] });
        yield* settled;

        const drawn = told.at(-1)?.[USER]?.rows;

        assert.deepEqual(
          drawn?.hosts.map((line) => line.name),
          ["build box", "studio"],
        );
        assert.equal(drawn?.installScriptUrl, INSTALL_SCRIPT);
      }),
    ),
);

it.effect(
  "past its sync id, a moved host is laid over the ones drawn, a gone one leaves, and the rest are not sent again",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const told: AppHosts[] = [];
        const asked: string[] = [];

        const sealed = (
          rows: readonly HostLiveRow[],
          sync: { readonly past?: string; readonly next: string },
          gone: readonly string[] = [],
        ) => ({
          url: LIVE_POLL_URL,
          installScriptUrl: INSTALL_SCRIPT,
          queries: {
            hosts: {
              capability: LIVE_POLL_URL,
              queryFingerprint: LIVE_POLL_URL,
              expiresAt: 0,
              rows,
              sync,
              gone,
            },
          },
        });

        const every = [
          host("host-1", "build box"),
          host("host-2", "studio"),
          host("host-3", "attic"),
        ];

        const answers = new Map([
          ["", sealed(every, { next: "1" })],
          ["1", sealed([host("host-2", "studio two")], { past: "1", next: "2" })],
          ["2", sealed([], { past: "2", next: "3" }, ["host-3"])],
        ]);

        const hosts = yield* heldHosts({
          seal: (_userId, _poll, _after, sync) =>
            Effect.suspend(() => {
              asked.push(sync);
              const answer = answers.get(sync);

              return answer === undefined ? Effect.never : Effect.succeed(answer);
            }),
          accountId: () => USER,
          gate: () => true,
          pool: yield* entityPool(),
          tell: (held) => {
            told.push(held);
          },
        });

        yield* hosts.open;
        yield* hosts.hold(USER);
        yield* TestClock.adjust("5 seconds");

        assert.deepEqual(
          told.at(-1)?.[USER]?.rows?.hosts.map((line) => line.name),
          ["build box", "studio two"],
        );
        assert.deepEqual(asked, ["", "1", "2", "3"]);
      }),
    ),
);
