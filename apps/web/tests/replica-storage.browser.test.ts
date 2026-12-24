import { KEPT_ROWS_GENERATION_VALUE, keptRowsHash, META_KEY } from "@repo/host/local-database";
import { DEVICE_KEPT_KINDS } from "@repo/host/sync-switches";
import { replicaStorageContract } from "@repo/sync/testing/replica-storage-contract";
import { Duration, Effect } from "effect";
import collectionsSql from "../../../packages/host/fixtures/previous-store/collections.sql?raw";
import { OPEN_TIMEOUT, usableOpfsDisk } from "../src/app/web-kept-collections";
import { opfsDatabase } from "../src/app/web-kept-sqlite";
import { storeFreeFor, webLocalStore } from "../src/app/web-local-store";

const GENERATION = "previous-build";

function databaseLaid(
  name: string,
  version: number,
  lay: (database: IDBDatabase) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onerror = () => reject(request.error);

    request.onupgradeneeded = () => lay(request.result);

    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
}

function rowsLaid(database: IDBDatabase, hash: string): void {
  const row = database.createObjectStore("row", { keyPath: ["kind", "key"] });
  row.put({ kind: "task", key: "t1", row: '{"id":"t1","name":"First"}' });
  row.put({ kind: "task", key: "t2", row: '{"id":"t2","name":"Second"}' });

  const held = database.createObjectStore("held", { keyPath: ["read", "workspace", "key"] });
  held.createIndex("row", ["kind", "key"]);
  held.createIndex("order", ["read", "workspace", "position"]);
  held.put({ read: "taskList", workspace: "w1", kind: "task", key: "t2", position: 0 });
  held.put({ read: "taskList", workspace: "w1", kind: "task", key: "t1", position: 1 });

  const cursor = database.createObjectStore("cursor", { keyPath: ["read", "workspace"] });
  cursor.put({ read: "taskList", workspace: "w1", cursor: '{"syncId":"7"}' });

  const meta = database.createObjectStore("meta", { keyPath: "key" });
  meta.put({ key: "generation", value: GENERATION });
  meta.put({ key: META_KEY.SCHEMA_HASH, value: hash });
  meta.put({ key: META_KEY.ROWS_GENERATION, value: KEPT_ROWS_GENERATION_VALUE });
}

function queuesLaid(database: IDBDatabase): void {
  const outbox = database.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
  outbox.createIndex("key", "key", { unique: true });
  outbox.put({ name: "tasks.rename", key: "k1", input: '{"taskId":"t1"}', at: 5 });
  outbox.put({ name: "tasks.rename", key: "k2", input: '{"taskId":"t2"}', at: 6 });
  database.createObjectStore("refused", { keyPath: "seq", autoIncrement: true });
  database.createObjectStore("draft", { keyPath: "task" });
  database.createObjectStore("meta", { keyPath: "key" }).put({
    key: "generation",
    value: GENERATION,
  });
}

const previousStoreLaid = (accountId: string) =>
  Effect.flatMap(keptRowsHash, (hash) =>
    Effect.promise(async () => {
      await databaseLaid(`vespin.local:${accountId}`, 1, (database) => rowsLaid(database, hash));
      await databaseLaid(`vespin.local:${accountId}:queues`, 2, queuesLaid);

      const collections = await opfsDatabase(
        `vc/${accountId}/c.sqlite`,
        Duration.toMillis(OPEN_TIMEOUT),
      );

      await collections.execute(collectionsSql);
      await collections.close?.();
    }),
  );

replicaStorageContract(
  "the web tab's IndexedDB, its collections in OPFS SQLite",
  Effect.gen(function* () {
    const disk = yield* Effect.promise(() =>
      usableOpfsDisk(navigator.storage, localStorage, (account) =>
        storeFreeFor(navigator.locks, account),
      ),
    );

    return {
      storage: webLocalStore({
        databases: indexedDB,
        keyRange: IDBKeyRange,
        locks: navigator.locks,
        kept: DEVICE_KEPT_KINDS,
        disk,
      }),
      leftByPreviousBuild: previousStoreLaid,
    };
  }),
);
