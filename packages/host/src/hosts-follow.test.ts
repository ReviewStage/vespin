import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { HostLiveRow } from "@repo/features/host-live";
import { entityPool } from "@repo/sync";
import { Effect } from "effect";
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
