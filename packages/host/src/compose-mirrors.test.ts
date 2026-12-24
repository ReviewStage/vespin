import { randomUUID } from "node:crypto";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { fixedBearer } from "@repo/features";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import { GATEWAY_CLIENT_ROLE, GATEWAY_METHOD } from "@repo/gateway";
import { Duration, Effect, FileSystem, Path, Stream } from "effect";
import { TestClock } from "effect/testing";
import { composeMirrors } from "./compose-mirrors.js";

const SCRIPT_FAILS = () => "exit 1";

const refusedMirror = (listed: boolean) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const agentId = randomUUID();
    yield* fileSystem.makeDirectory(path.join(folder, agentId));
    const counted: string[] = [];
    let failed = false;

    const mirrors = yield* composeMirrors({
      kernel: {
        hostedServiceBaseUrl: "https://app.test",
        emit: (_event, payload) => {
          if (JSON.stringify(payload).includes("refused")) failed = true;
        },
        runMode: { sendsNetwork: true },
      },
      account: { credential: fixedBearer("token-fixture") },
      openSocket: () => Effect.succeed({ refused: 404 }),
      platform: {
        folder,
        prefetchScript: SCRIPT_FAILS,
        worktreeScript: SCRIPT_FAILS,
        listScript: SCRIPT_FAILS,
        removeScript: SCRIPT_FAILS,
      },
      agentListed: () => (listed ? { repository: null } : undefined),
      listDrawn: () => true,
      listings: Effect.succeed(Stream.never),
      recordProductEvent: (name) => void counted.push(name),
    });

    return {
      agentId,
      counted,
      mirrors,
      refused: Effect.gen(function* () {
        while (!failed) {
          yield* TestClock.adjust(Duration.minutes(1));
          yield* Effect.yieldNow;
        }

        for (let turn = 0; turn < 10; turn += 1) yield* Effect.yieldNow;
      }),
    };
  });

it.effect("the check of leftover folders counts no mirror failure for a folder no agent owns", () =>
  Effect.gen(function* () {
    const { counted, mirrors, refused } = yield* refusedMirror(false);
    yield* mirrors.lifetime;
    yield* refused;

    expect(counted).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a listed agent's refused mirror is counted", () =>
  Effect.gen(function* () {
    const { agentId, counted, mirrors, refused } = yield* refusedMirror(true);
    const ensure = mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE];
    yield* Effect.exit(
      ensure(
        { agentId },
        { client: { clientId: "panel-fixture", role: GATEWAY_CLIENT_ROLE.OPERATOR } },
      ),
    );
    yield* refused;

    expect(counted).toEqual([PRODUCT_EVENT.MIRROR_FAIL]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
