import { statSync } from "node:fs";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { recordingTelemetry } from "@repo/host/testing/recording-telemetry";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import { expect, vi } from "vitest";
import type { OpenDatabaseAsync } from "./expo-connections.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { keptFilesSized } from "./kept-files.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-private";

const CHECKPOINT = "PRAGMA wal_checkpoint(PASSIVE)";

const bytesOf = (path: string) => statSync(path, { throwIfNoEntry: false })?.size ?? 0;

const checkpointing =
  (answer: () => Promise<readonly object[]>): OpenDatabaseAsync =>
  async (...place) => {
    const database = await nodeOpenDatabaseAsync(...place);

    return {
      ...database,
      getAllAsync: async <Row>(sql: string, params: Parameters<typeof database.getAllAsync>[1]) => {
        if (sql !== CHECKPOINT) return database.getAllAsync<Row>(sql, params);

        // SAFETY: the stand-in answers the columns a checkpoint's row names.
        return (await answer()) as Row[];
      },
    };
  };

const measured = (accountDatabase: boolean, openAsync: OpenDatabaseAsync = nodeOpenDatabaseAsync) =>
  Effect.gen(function* () {
    const recording = recordingTelemetry();
    const root = yield* temporaryDirectoryScoped();

    const driver = expoSqliteDriver(
      nodeOpenDatabase,
      openAsync,
      undefined,
      () => Promise.resolve(accountDatabase),
      bytesOf,
    );

    const size = yield* Effect.gen(function* () {
      const backend = yield* sqliteBackend(root);
      const kept = yield* (yield* backend.open(ACCOUNT)).collections;

      return yield* kept?.sized ?? Effect.die("the phone sizes its store");
    }).pipe(
      Effect.provide(Layer.merge(recording.layer, Layer.succeed(LocalDatabaseDriver, driver))),
    );

    return { root, size, recording };
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)));

for (const accountDatabase of [false, true])
  it.live(
    `measures ${accountDatabase ? "the one account file" : "the collections file"}, its -wal and its -shm, then checkpoints it, and tells no path or account`,
    () =>
      Effect.gen(function* () {
        const { root, size, recording } = yield* measured(accountDatabase);

        expect(size.files).toEqual({
          databaseBytes: expect.any(Number),
          walBytes: expect.any(Number),
          shmBytes: 32_768,
          checkpoint: { milliseconds: expect.any(Number), outcome: "complete" },
        });
        expect(size.files?.databaseBytes).toBeGreaterThan(0);
        expect(size.files?.walBytes).toBeGreaterThan(0);

        expect(recording.of("storage.sqlite.file_size")).toEqual([
          { value: size.files?.databaseBytes, file: "database" },
          { value: size.files?.walBytes, file: "wal" },
          { value: 32_768, file: "shm" },
        ]);
        expect(recording.of("storage.sqlite.checkpoint")).toEqual([
          { value: size.files?.checkpoint.milliseconds, outcome: "complete" },
        ]);

        const told = JSON.stringify([size, recording.metrics]);
        expect(told).not.toContain(root);
        expect(told).not.toContain(ACCOUNT);
        expect(told).not.toContain('.sqlite"');
      }),
  );

it.live("times the checkpoint alone, and tells one that readers held back from a whole one", () =>
  Effect.gen(function* () {
    let now = 0;
    yield* Effect.acquireRelease(
      Effect.sync(() => vi.spyOn(performance, "now").mockImplementation(() => now)),
      (clock) => Effect.sync(() => clock.mockRestore()),
    );

    const { size } = yield* measured(
      false,
      checkpointing(async () => {
        now += 40;

        return [{ busy: 0, log: 9, checkpointed: 4 }];
      }),
    );

    expect(size.files?.checkpoint).toEqual({ milliseconds: 40, outcome: "partial" });
  }).pipe(Effect.scoped),
);

it.live("still tells the sizes where the checkpoint fails, and not what SQLite said", () =>
  Effect.gen(function* () {
    const { size, recording } = yield* measured(
      false,
      checkpointing(() => Promise.reject(new Error(`disk I/O error: ${ACCOUNT}`))),
    );

    expect(size.files?.databaseBytes).toBeGreaterThan(0);
    expect(size.files?.checkpoint.outcome).toBe("failed");
    expect(JSON.stringify([size, recording.metrics])).not.toContain(ACCOUNT);
  }),
);

it.live("a -wal and a -shm that are not there measure nothing", () =>
  Effect.gen(function* () {
    const file = `${yield* temporaryDirectoryScoped()}/kept.sqlite`;
    const { execSync, closeSync } = nodeOpenDatabase("kept.sqlite", undefined, file.slice(0, -12));
    execSync("CREATE TABLE kept (id INTEGER)");
    closeSync();

    expect(keptFilesSized(bytesOf, file)?.()).toEqual({
      databaseBytes: 8192,
      walBytes: 0,
      shmBytes: 0,
    });
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);
