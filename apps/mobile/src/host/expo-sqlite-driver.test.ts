import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { LocalDatabaseDriver, openLocalDatabase } from "@repo/host/local-database";
import { sqliteBackend } from "@repo/host/local-sqlite";
import { previousStoreLaid } from "@repo/host/testing/previous-store";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { replicaStorageContract } from "@repo/sync/testing/replica-storage-contract";
import { Array as Arr, Effect, Layer, Predicate } from "effect";
import type { SQLiteBindParams, SQLiteBindValue } from "expo-sqlite";
import { expect } from "vitest";
import { expoFileSystem } from "./expo-file-system.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase, nodeValues } from "./node-sqlite-stand-in.js";

const ACCOUNT = "account-1";

function listed(params: SQLiteBindParams): readonly SQLiteBindValue[] {
  const values = Arr.isArray(params) ? params : Object.values(params);

  return values.map((value) => (Predicate.isBoolean(value) ? Number(value) : value));
}

function nodeAsyncConnection(file: string) {
  const database = new DatabaseSync(file);

  return {
    execAsync: async (source: string) => {
      database.exec(source);
    },
    getAllAsync: async <T>(source: string, params: SQLiteBindParams = []) =>
      // SAFETY: each statement TanStack's persistence reads names the columns of the row type it asks for.
      database.prepare(source).all(...nodeValues(listed(params))) as T[],
    runAsync: async (source: string, params: SQLiteBindParams = []) => {
      const ran = database.prepare(source).run(...nodeValues(listed(params)));

      return { lastInsertRowId: Number(ran.lastInsertRowid), changes: Number(ran.changes) };
    },
    closeAsync: async () => database.close(),
  };
}

const nodeOpenDatabaseAsync: Parameters<typeof expoSqliteDriver>[1] = async (
  name,
  _options,
  directory,
) => {
  const file = `${directory}/${name}`;

  return nodeAsyncConnection(file);
};

class NodeDirectory {
  private readonly path: string;

  constructor(uri: string) {
    this.path = fileURLToPath(uri);
  }

  get exists(): boolean {
    return existsSync(this.path) && statSync(this.path).isDirectory();
  }

  create(options: { readonly intermediates: boolean; readonly idempotent: boolean }): void {
    if (options.idempotent && this.exists) return;
    mkdirSync(this.path, { recursive: options.intermediates });
  }

  list(): readonly unknown[] {
    return readdirSync(this.path);
  }

  delete(): void {
    rmSync(this.path, { recursive: true });
  }
}

class NodeFile {
  private readonly path: string;

  constructor(uri: string) {
    this.path = fileURLToPath(uri);
  }

  get exists(): boolean {
    return existsSync(this.path) && statSync(this.path).isFile();
  }

  get parentDirectory(): NodeDirectory {
    return new NodeDirectory(pathToFileURL(dirname(this.path)).href);
  }

  textSync(): string {
    return readFileSync(this.path, "utf8");
  }

  writeSync(content: string | Uint8Array): void {
    writeFileSync(this.path, content);
  }

  moveSync(destination: NodeFile): void {
    renameSync(this.path, destination.path);
  }

  delete(): void {
    rmSync(this.path);
  }
}

const device = Layer.mergeAll(
  expoFileSystem({ File: NodeFile, Directory: NodeDirectory }),
  NodePath.layer,
  Layer.succeed(LocalDatabaseDriver, expoSqliteDriver(nodeOpenDatabase, nodeOpenDatabaseAsync)),
);

it.effect("keeps a row written through the driver for the next open", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

    yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database.prepare("INSERT INTO row VALUES (?, ?, ?)").run("plan", "p1", '{"title":"Ship"}'),
      ),
    );

    const rows = yield* Effect.scoped(
      Effect.map(openLocalDatabase(root, ACCOUNT), (database) =>
        database.prepare("SELECT kind, key, row FROM row WHERE kind = ?").all("plan"),
      ),
    );

    expect(rows).toEqual([{ kind: "plan", key: "p1", row: '{"title":"Ship"}' }]);
  }).pipe(Effect.scoped, Effect.provide(device)),
);

it.effect(
  "the kept collections let go of their file while the app is in the background, and a read asked there finishes once it reopens",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
      let open = 0;

      const counted: Parameters<typeof expoSqliteDriver>[1] = async (name, options, directory) => {
        const database = await nodeOpenDatabaseAsync(name, options, directory);
        open += 1;

        return {
          ...database,
          closeAsync: async () => {
            open -= 1;
            await database.closeAsync();
          },
        };
      };

      const { collections } = expoSqliteDriver(nodeOpenDatabase, counted);
      assert.ok(collections !== undefined);
      const kept = yield* Effect.promise(() => collections.open(`${root}/collections.sqlite`));
      const { parking, generations } = kept;
      assert.ok(parking !== undefined && generations?.claimCacheGeneration !== undefined);
      yield* Effect.promise(() => parking.park());
      const whileAway = open;
      const claiming = generations.claimCacheGeneration("inboxThread");
      yield* Effect.promise(() => parking.resume());
      const claimed = yield* Effect.promise(() => claiming);
      yield* Effect.promise(() => kept.close());

      expect({ whileAway, claimed: claimed.claimId.length > 0, afterClose: open }).toEqual({
        whileAway: 0,
        claimed: true,
        afterClose: 0,
      });
    }),
);

it.effect(
  "a move to the background while a write transaction is open lets it commit before the file closes",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));
      let parkMidway: (() => Promise<void>) | undefined;
      let parkedMidway: (parked: Promise<void>) => void = () => undefined;

      const midway = new Promise<void>((parked) => {
        parkedMidway = parked;
      });

      let open = 0;

      const parkingMidway: Parameters<typeof expoSqliteDriver>[1] = async (
        name,
        options,
        directory,
      ) => {
        const database = await nodeOpenDatabaseAsync(name, options, directory);
        open += 1;

        return {
          ...database,
          execAsync: async (source: string) => {
            await database.execAsync(source);
            const park = parkMidway;

            if (source !== "BEGIN IMMEDIATE" || park === undefined) return;
            parkMidway = undefined;
            parkedMidway(park());
          },
          closeAsync: async () => {
            open -= 1;
            await database.closeAsync();
          },
        };
      };

      const { collections } = expoSqliteDriver(nodeOpenDatabase, parkingMidway);
      assert.ok(collections !== undefined);
      const kept = yield* Effect.promise(() => collections.open(`${root}/collections.sqlite`));
      const { parking, generations } = kept;
      assert.ok(parking !== undefined && generations?.claimCacheGeneration !== undefined);
      parkMidway = parking.park;

      const claiming = generations.claimCacheGeneration("inboxThread").then(
        () => "claimed",
        (cause: unknown) => String(cause),
      );

      yield* Effect.promise(() => midway);
      const whileAway = open;
      yield* Effect.promise(() => parking.resume());
      const claimed = yield* Effect.promise(() => claiming);
      yield* Effect.promise(() => kept.close());

      expect({ whileAway, claimed }).toEqual({ whileAway: 0, claimed: "claimed" });
    }),
);

replicaStorageContract(
  "iOS's SQLite through the Expo driver",
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped().pipe(Effect.provide(NodeFileSystem.layer));

    return {
      storage: yield* sqliteBackend(root),
      leftByPreviousBuild: (accountId: string) => previousStoreLaid(root, accountId),
    };
  }).pipe(Effect.provide(device)),
);
