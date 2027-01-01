import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  copySessions,
  deleteSession,
  holdsSession,
  type SessionEntry,
  type SessionEntryKey,
} from "@repo/database/models/claude-session-segments";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { purgeToolResults } from "@repo/database/models/tool-result-purge";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import { Duration, Effect, Fiber, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { purgeAttachmentBlobs } from "./attachment-blob-purge.js";
import { BlobStore } from "./blob-store.js";
import {
  appendSessionEntries,
  loadSessionEntries,
  loadSessionEntryPage,
  readSessionEntryOfUuid,
} from "./session-segments.js";

const blobs = memoryBlobStore();

const KEY = { projectKey: "-workspace-repository", sessionId: "6f1c2a4e-0d3b-4c55-9a8e" };

const said = (uuid: string, more: SessionEntry = {}): SessionEntry => ({
  type: "user",
  uuid,
  parentUuid: null,
  ...more,
});

const compaction = (uuid: string, uuids: readonly string[]): SessionEntry => ({
  type: "system",
  subtype: "compact_boundary",
  uuid,
  compactMetadata: { preservedMessages: { uuids } },
});

const openTarget = Effect.gen(function* () {
  const userId = yield* openAccount;
  const conversationId = yield* openAgentConversation(userId, yield* openWorkspace(userId));

  return { userId, conversationId } satisfies ConversationTarget;
});

const pagesOf = (
  target: ConversationTarget,
  key: SessionEntryKey,
  options?: { readonly fromLatestCompaction?: boolean },
) =>
  Effect.gen(function* () {
    const pages: Array<readonly SessionEntry[]> = [];
    let after: number | null = null;

    do {
      const page: { readonly entries: readonly SessionEntry[]; readonly next: number | null } =
        yield* loadSessionEntryPage(target, key, after, options);

      pages.push(page.entries);
      after = page.next;
    } while (after !== null);

    return pages;
  });

const uuidsOf = (pages: ReadonlyArray<readonly SessionEntry[]>) =>
  pages.flat().map((entry) => entry.uuid ?? entry.type);

it.layer(Layer.mergeAll(getTestDB(), blobs.layer))("a harness transcript kept in Blob", (it) => {
  it.effect("loads back as the runner wrote it, whole and by one entry's id", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const first = [said("a", { text: "\uFEFFé 🎒 \u0000" }), { type: "summary", summary: "s" }];
      const second = [said("b", { zebra: 1, apple: 2 })];
      yield* appendSessionEntries(target, KEY, first);
      yield* appendSessionEntries(target, KEY, second);

      const whole = Option.getOrThrow(yield* loadSessionEntries(target, KEY));
      assert.equal(JSON.stringify(whole), JSON.stringify([...first, ...second]));
      assert.deepEqual(yield* readSessionEntryOfUuid(target, "b"), Option.some(second[0]));
      assert.deepEqual(yield* readSessionEntryOfUuid(target, "c"), Option.none());
      assert.deepEqual(
        yield* loadSessionEntries(target, { ...KEY, subpath: "subagents/agent-1" }),
        Option.none(),
      );
    }),
  );

  it.effect("pages in order within a bound on its bytes and on its appends", () =>
    Effect.gen(function* () {
      const large = yield* openTarget;
      const long = yield* openTarget;
      const sizes = ["a", "b", "c"].map((uuid) => said(uuid, { text: uuid.repeat(1_500_000) }));
      const many = Array.from({ length: 300 }, (_, at) => said(`many-${at}`));

      for (const entry of sizes) yield* appendSessionEntries(large, KEY, [entry]);

      for (const entry of many) yield* appendSessionEntries(long, KEY, [entry]);

      assert.deepEqual(
        yield* pagesOf(large, KEY),
        sizes.map((entry) => [entry]),
      );
      const pages = yield* pagesOf(long, KEY);
      assert.deepEqual(
        pages.map((page) => page.length),
        [256, 44],
      );
      assert.deepEqual(pages.flat(), many);
    }),
  );

  it.effect(
    "resumed from its latest compaction, starts at the messages it preserved and keeps what is not conversation from before them",
    () =>
      Effect.gen(function* () {
        const target = yield* openTarget;
        yield* appendSessionEntries(target, KEY, [said("a"), { type: "custom-title" }]);
        yield* appendSessionEntries(target, KEY, [said("b")]);
        yield* appendSessionEntries(target, KEY, [said("unpreserved"), said("c")]);
        yield* appendSessionEntries(target, KEY, [compaction("boundary", ["c"]), said("d")]);

        const resumed = yield* pagesOf(target, KEY, { fromLatestCompaction: true });
        assert.deepEqual(uuidsOf(resumed), ["custom-title", "c", "boundary", "d"]);

        const copy = yield* openTarget;
        yield* copySessions(target, copy);
        assert.deepEqual(yield* pagesOf(copy, KEY, { fromLatestCompaction: true }), resumed);
        assert.deepEqual(uuidsOf(yield* pagesOf(target, KEY)), [
          "a",
          "custom-title",
          "b",
          "unpreserved",
          "c",
          "boundary",
          "d",
        ]);

        yield* appendSessionEntries(target, KEY, [compaction("unresolved", ["missing"])]);
        const whole = yield* pagesOf(target, KEY, { fromLatestCompaction: true });
        assert.equal(uuidsOf(whole)[0], "a");

        yield* appendSessionEntries(target, KEY, [compaction("bare", [])]);
        const bare = yield* pagesOf(target, KEY, { fromLatestCompaction: true });
        assert.deepEqual(uuidsOf(bare), ["custom-title", "bare"]);
      }),
  );

  it.effect("is purged only once no conversation's row names it, a takeover's copy included", () =>
    Effect.gen(function* () {
      const source = yield* openTarget;
      const copy = yield* openTarget;
      const before = new Set(blobs.objects.keys());
      yield* appendSessionEntries(source, KEY, [said("a")]);
      yield* copySessions(source, copy);
      yield* copySessions(source, copy, {
        projectKey: "-data-workspace-repository",
        keptProjects: [],
      });
      const [key = ""] = [...blobs.objects.keys()].filter((held) => !before.has(held));

      yield* deleteSession(source, KEY);
      yield* purgeAttachmentBlobs();
      assert.equal(blobs.objects.has(key), true);
      assert.deepEqual(yield* pagesOf(copy, KEY), [[said("a")]]);
      assert.equal(yield* holdsSession(copy, KEY.sessionId), true);

      yield* deleteConversations([copy.conversationId]);
      yield* purgeAttachmentBlobs();
      assert.equal(blobs.objects.has(key), false);
    }),
  );

  it.effect("is deleted with the results of a connected app whose tool it names", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const other = yield* openTarget;
      const called = said("a", { name: "mcp__x_mcp__gmail__get_thread" });
      yield* appendSessionEntries(target, KEY, [called]);
      yield* appendSessionEntries(other, KEY, [called]);

      const purge = (mark: string) =>
        purgeToolResults(target.userId, {
          partTypes: [],
          purgedPart: () => undefined,
          sessionMarks: [mark],
          workspaceId: undefined,
        });

      assert.equal((yield* purge("mcp__google-drive__")).sessions, 0);
      assert.equal((yield* purge("mcp__gmail__")).sessions, 1);
      assert.deepEqual(yield* loadSessionEntries(target, KEY), Option.none());
      assert.deepEqual(yield* loadSessionEntries(other, KEY), Option.some([called]));
    }),
  );

  it.effect("fails an append the store does not take in time, and names nothing", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const store = yield* BlobStore;

      const appending = yield* appendSessionEntries(target, KEY, [said("a")]).pipe(
        Effect.provideService(BlobStore, { ...store, put: () => Effect.never }),
        Effect.flip,
        Effect.forkChild,
      );

      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 200)));
      yield* TestClock.adjust(Duration.seconds(21));
      assert.equal((yield* Fiber.join(appending))._tag, "BlobStoreFailure");
      assert.deepEqual(yield* loadSessionEntries(target, KEY), Option.none());
    }),
  );

  it.effect("fails a load whose object cannot be read", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const before = new Set(blobs.objects.keys());
      yield* appendSessionEntries(target, KEY, [said(randomUUID())]);
      const [key = ""] = [...blobs.objects.keys()].filter((held) => !before.has(held));
      yield* (yield* BlobStore).put(key, new Uint8Array([1]), "application/gzip");

      const failure = yield* Effect.flip(loadSessionEntries(target, KEY));
      assert.equal(failure._tag, "BlobStoreFailure");
    }),
  );
});
