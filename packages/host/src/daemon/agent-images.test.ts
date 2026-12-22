import { createServer } from "node:http";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Fiber, Queue, Schema, SubscriptionRef } from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { AGENT_IMAGE_WARMING, agentImages } from "./agent-images.js";
import { SMOLVM_DISK } from "./smolvm-disk.js";

const OLD = `sha256:${"a".repeat(64)}`;
const NEW = `sha256:${"b".repeat(64)}`;
const NEWER = `sha256:${"c".repeat(64)}`;

const imageOf = (digest: string) => `ghcr.io/reviewstage/agent-image@${digest}`;

const decodeCreate = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ name: Schema.String, image: Schema.String })),
);

interface Pull {
  readonly image: string;
  readonly answered: Effect.Effect<void>;
  readonly cutOff: Effect.Effect<void>;
}

const pullingSmolvm = (socket: string) =>
  Effect.gen(function* () {
    const pulls = yield* Queue.unbounded<Pull>();
    const standing = new Set<string>();
    const deletes = { refusing: 0 };

    yield* Effect.acquireRelease(
      Effect.callback<ReturnType<typeof createServer>>((resume) => {
        const server = createServer((request, response) => {
          const chunks: Buffer[] = [];
          request.on("data", (chunk: Buffer) => chunks.push(chunk));
          request.on("end", () => {
            response.setHeader("content-type", "application/json");

            if (request.method === "DELETE" && deletes.refusing > 0) {
              deletes.refusing -= 1;
              response.statusCode = 500;

              return response.end("{}");
            }

            if (request.method === "DELETE") {
              standing.delete(path.basename(request.url ?? ""));

              return response.end("{}");
            }

            const { name, image } = decodeCreate(Buffer.concat(chunks).toString("utf8"));

            Queue.offerUnsafe(pulls, {
              image,
              answered: Effect.sync(() => {
                standing.add(name);
                response.end("{}");
              }),
              cutOff: Effect.sync(() => {
                standing.add(name);
                response.destroy();
              }),
            });
          });
        });

        server.listen(socket, () => resume(Effect.succeed(server)));
      }),
      (server) =>
        Effect.callback<void>((resume) => {
          server.closeAllConnections();
          server.close(() => resume(Effect.void));
        }),
    );

    return { pulls, standing, deletes };
  });

const macWith = (cached: readonly string[], freeBytes: number = SMOLVM_DISK.SEED_MIN_FREE_BYTES) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const machines = yield* temporaryDirectoryScoped();
    const seeds = path.join(machines, "Library", "Caches", "smolvm", "image-seeds");
    yield* fileSystem.makeDirectory(seeds, { recursive: true });

    const cache = (digests: readonly string[]) =>
      fileSystem.writeFileString(
        path.join(seeds, ".recent-images.json"),
        JSON.stringify(digests.map((digest, index) => [imageOf(digest), 1_000_000 - index])),
      );

    yield* cache(cached);
    const socket = path.join(machines, "s.sock");
    const smolvm = yield* pullingSmolvm(socket);
    const wanted = yield* SubscriptionRef.make<string | undefined>(undefined);

    const images = yield* agentImages({
      socket,
      machines,
      wanted,
      asking: Effect.void,
      diskFreeBytes: () => Effect.succeed(freeBytes),
    });

    yield* Effect.forkScoped(images.keptWarm);

    return { ...smolvm, images, wanted, cache };
  });

const nextTick = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));

const pulledAfterWaiting = (pulls: Queue.Queue<Pull>) =>
  Effect.raceFirst(
    Queue.take(pulls),
    Effect.forever(Effect.andThen(TestClock.adjust(AGENT_IMAGE_WARMING.RETRY_AFTER), nextTick)),
  );

const waitedOut = Effect.forEach(
  Array.from({ length: 50 }),
  () => Effect.andThen(TestClock.adjust(AGENT_IMAGE_WARMING.RETRY_AFTER), nextTick),
  { discard: true },
);

describe("agentImages", () => {
  it.effect("an agent started while a new image downloads boots the last cached one", () =>
    Effect.gen(function* () {
      const { images, wanted, pulls, cache } = yield* macWith([OLD]);
      yield* SubscriptionRef.set(wanted, NEW);
      const pull = yield* Queue.take(pulls);

      expect(pull.image).toBe(imageOf(NEW));
      expect(yield* images.booted(NEW)).toBe(imageOf(OLD));

      yield* cache([NEW, OLD]);
      yield* pull.answered;

      expect(yield* images.booted(NEW)).toBe(imageOf(NEW));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("an image once cached is not downloaded again until another is named", () =>
    Effect.gen(function* () {
      const { wanted, pulls, cache, standing } = yield* macWith([OLD]);
      yield* SubscriptionRef.set(wanted, NEW);
      const pull = yield* Queue.take(pulls);
      yield* cache([NEW, OLD]);
      yield* pull.answered;
      yield* waitedOut;

      expect(yield* Queue.size(pulls)).toBe(0);
      expect(standing.size).toBe(0);

      yield* SubscriptionRef.set(wanted, NEWER);

      expect((yield* Queue.take(pulls)).image).toBe(imageOf(NEWER));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("a VM left by a refused delete is deleted later, with no second download", () =>
    Effect.gen(function* () {
      const { wanted, pulls, cache, standing, deletes } = yield* macWith([OLD]);
      yield* SubscriptionRef.set(wanted, NEW);
      const pull = yield* Queue.take(pulls);
      yield* cache([NEW, OLD]);
      deletes.refusing = 1;
      yield* pull.answered;
      yield* waitedOut;

      expect(deletes.refusing).toBe(0);
      expect(standing.size).toBe(0);
      expect(yield* Queue.size(pulls)).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("an image cached before the host started is not downloaded again", () =>
    Effect.gen(function* () {
      const { wanted, pulls } = yield* macWith([NEW]);
      yield* SubscriptionRef.set(wanted, NEW);
      yield* waitedOut;

      expect(yield* Queue.size(pulls)).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("an agent on a Mac with no cached image boots the wanted one", () =>
    Effect.gen(function* () {
      const { images } = yield* macWith([]);

      expect(yield* images.booted(NEW)).toBe(imageOf(NEW));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("a launch's image is downloaded even where no beat named it", () =>
    Effect.gen(function* () {
      const { images, pulls } = yield* macWith([OLD]);
      yield* images.booted(NEW);

      expect((yield* Queue.take(pulls)).image).toBe(imageOf(NEW));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("a launch queued before a new image was named leaves the new one downloading", () =>
    Effect.gen(function* () {
      const { images, wanted, pulls } = yield* macWith([OLD]);
      yield* SubscriptionRef.set(wanted, NEW);
      yield* (yield* Queue.take(pulls)).answered;
      yield* images.booted(OLD);

      expect((yield* pulledAfterWaiting(pulls)).image).toBe(imageOf(NEW));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("beats and launches naming an image share one download", () =>
    Effect.gen(function* () {
      const { images, wanted, pulls } = yield* macWith([OLD]);
      yield* SubscriptionRef.set(wanted, NEW);
      yield* Queue.take(pulls);

      yield* SubscriptionRef.set(wanted, NEW);
      yield* Effect.all([images.booted(NEW), images.booted(NEW)], { concurrency: 2 });
      yield* TestClock.adjust(AGENT_IMAGE_WARMING.RETRY_AFTER);
      yield* nextTick;

      expect(yield* Queue.size(pulls)).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("a download cut off by a lost network leaves the cached image and starts again", () =>
    Effect.gen(function* () {
      const { images, wanted, pulls, standing } = yield* macWith([OLD]);
      yield* SubscriptionRef.set(wanted, NEW);
      yield* (yield* Queue.take(pulls)).cutOff;

      expect(yield* images.booted(NEW)).toBe(imageOf(OLD));
      expect((yield* pulledAfterWaiting(pulls)).image).toBe(imageOf(NEW));
      expect(standing.size).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("a Mac short of disk space downloads nothing", () =>
    Effect.gen(function* () {
      const { wanted, pulls } = yield* macWith([OLD], SMOLVM_DISK.SEED_MIN_FREE_BYTES - 1);
      const pulling = yield* Effect.forkChild(Queue.take(pulls));
      yield* SubscriptionRef.set(wanted, NEW);
      yield* nextTick;
      yield* TestClock.adjust(AGENT_IMAGE_WARMING.RETRY_AFTER);
      yield* nextTick;

      expect(pulling.pollUnsafe()).toBeUndefined();
      yield* Fiber.interrupt(pulling);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
