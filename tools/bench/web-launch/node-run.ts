import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { Effect, Exit, Layer, Scope } from "effect";
import { TestClock } from "effect/testing";
import { LocalDatabaseDriver } from "../../../packages/host/src/local-database.js";
import { sqliteBackend } from "../../../packages/host/src/local-sqlite.js";
import { nodeSqliteDriverLayer } from "../../../packages/host/src/node/index.js";
import { DEVICE_KEPT_KINDS } from "../../../packages/host/src/sync-switches.js";
import { HOUSEKEEPING, type Housekeeping, housekeepingOf } from "./page/housekeeping.js";
import { filled, relaunched } from "./page/launch.js";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((each) => each !== "--"),
  options: {
    housekeeping: { type: "string", multiple: true },
    runs: { type: "string", default: "20" },
    warm: { type: "string", default: "2" },
    tasks: { type: "string", default: "300" },
    agents: { type: "string", default: "600" },
  },
});

const modes = (values.housekeeping ?? [HOUSEKEEPING.AFTER_LIST]).map((asked) => {
  const mode = housekeepingOf(asked);
  assert.ok(mode, `unknown housekeeping ${asked}`);

  return mode;
});

const platform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.gen(function* () {
      const driver = yield* LocalDatabaseDriver;
      assert.ok(driver.collections);

      return { ...driver, collections: { ...driver.collections, kept: DEVICE_KEPT_KINDS } };
    }),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

const scoped = <A, E, R>(effect: Effect.Effect<A, E, R | Scope.Scope>) =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    const result = yield* Scope.provide(scope)(effect);
    yield* Scope.close(scope, Exit.void);

    return result;
  });

const percentile = (sorted: readonly number[], at: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil(at * sorted.length) - 1)] ?? Number.NaN;

const launches = Effect.gen(function* () {
  const work = mkdtempSync(path.join(tmpdir(), "node-launch-"));
  const template = path.join(work, "template");

  const counts = yield* scoped(
    Effect.flatMap(sqliteBackend(template), (backend) =>
      filled(backend, Number(values.tasks), Number(values.agents)),
    ),
  ).pipe(Effect.provide(TestClock.layer()));

  console.log(`filled: ${JSON.stringify(counts)}`);
  const timed = new Map<Housekeeping, number[]>(modes.map((mode) => [mode, []]));
  const warm = Number(values.warm);
  const rounds = Number(values.runs) + warm;

  for (let round = 0; round < rounds; round += 1) {
    for (const mode of round % 2 === 0 ? modes : [...modes].reverse()) {
      const dir = path.join(work, `run-${mode}`);
      rmSync(dir, { recursive: true, force: true });
      cpSync(template, dir, { recursive: true });

      const launched = yield* scoped(
        Effect.flatMap(sqliteBackend(dir), (backend) =>
          relaunched(backend, { mark: () => undefined, now: () => performance.now() }, mode),
        ),
      );

      if (round >= warm) timed.get(mode)?.push(launched.listedMs);
      console.log(
        `${mode} ${round < warm ? "warm" : round - warm}: ${launched.listedMs.toFixed(1)} ms`,
      );
    }
  }

  rmSync(work, { recursive: true, force: true });

  for (const [mode, times] of timed) {
    const sorted = [...times].sort((a, b) => a - b);
    console.log(
      `${mode}: store opened → list drawn p50 ${percentile(sorted, 0.5).toFixed(1)} ms, p90 ${percentile(sorted, 0.9).toFixed(1)} ms`,
    );
  }
});

await Effect.runPromise(launches.pipe(Effect.provide(platform)));
