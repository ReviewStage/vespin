import { createHash, randomUUID } from "node:crypto";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { fixedBearer } from "@repo/features";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import { MIRROR_STANDING } from "@repo/features/mirror-steps";
import {
  MIRROR_FRAME,
  type MirrorFrame,
  mirrorFrameSchema,
} from "@repo/features/sandbox-mirror-wire";
import { TUNNEL_CLOSE, TUNNEL_FRAME } from "@repo/features/sandbox-tunnel-wire";
import { GATEWAY_METHOD } from "@repo/gateway";
import type { WireBoundaryInput } from "@repo/wire";
import { Deferred, Duration, Effect, Fiber, FileSystem, Path, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import { composeMirrors } from "./compose-mirrors.js";
import { mirrorMatchInProcess } from "./mirror-match-remote.js";
import { serveMirrorMatch } from "./mirror-match-worker.js";

const SCRIPT_FAILS = () => "exit 1";

const REFUSED = { refused: 404 };

const closedWith = (close: number) => ({
  socket: { arrivals: Stream.make({ close }), send: () => Effect.void },
});

const failedMirror = (
  listed: boolean,
  opening: () => typeof REFUSED | ReturnType<typeof closedWith> = () => REFUSED,
) =>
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
          if (JSON.stringify(payload).includes(`"${MIRROR_STANDING.FAILED}"`)) failed = true;
        },
        runMode: { sendsNetwork: true },
      },
      account: { credential: fixedBearer("token-fixture") },
      openSocket: () => Effect.sync(opening),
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
      settled: Effect.gen(function* () {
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
    const { counted, mirrors, settled } = yield* failedMirror(false);
    yield* mirrors.lifetime;
    yield* settled;

    expect(counted).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a listed agent's refused mirror is counted", () =>
  Effect.gen(function* () {
    const { agentId, counted, mirrors, settled } = yield* failedMirror(true);
    const ensure = mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE];
    yield* Effect.exit(ensure({ agentId }));
    yield* settled;

    expect(counted).toEqual([PRODUCT_EVENT.MIRROR_FAIL]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "a put-away sandbox's mirror is not counted, and the same failure after it is again",
  () =>
    Effect.gen(function* () {
      let code: number = TUNNEL_CLOSE.UNAVAILABLE;
      const { agentId, counted, mirrors } = yield* failedMirror(true, () => closedWith(code));

      const countedAfter = (close: number) =>
        Effect.gen(function* () {
          code = close;
          yield* Effect.exit(mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE]({ agentId }));

          return counted.length;
        });

      expect(yield* countedAfter(TUNNEL_CLOSE.UNAVAILABLE)).toBe(1);
      expect(yield* countedAfter(TUNNEL_CLOSE.UNAVAILABLE)).toBe(1);
      expect(yield* countedAfter(TUNNEL_CLOSE.NOT_RUNNING)).toBe(1);
      expect(yield* countedAfter(TUNNEL_CLOSE.UNAVAILABLE)).toBe(2);
    }).pipe(Effect.provide(NodeServices.layer)),
);

const frameText = (frame: MirrorFrame) =>
  JSON.stringify({
    type: TUNNEL_FRAME.DATA,
    channel: 0,
    data: Buffer.from(JSON.stringify(Schema.encodeSync(mirrorFrameSchema)(frame))).toString(
      "base64",
    ),
  });

it.effect("a closed mirror's hashes are dropped, and its root matches again from the disk", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const agentId = randomUUID();
    const worktree = path.join(folder, agentId, "repository");
    const hash = createHash("sha256").update("first").digest("hex");
    yield* TestClock.setTime(Duration.toMillis(Duration.minutes(1)));

    const written = (text: string) =>
      Effect.gen(function* () {
        const file = path.join(worktree, "file.txt");
        yield* fileSystem.makeDirectory(path.join(worktree, ".git"), { recursive: true });
        yield* fileSystem.writeFileString(file, text);
        yield* fileSystem.utimes(file, 1, 1);
      });

    let toWorker = (_message: WireBoundaryInput): void => undefined;
    let toHost = (_message: WireBoundaryInput): void => undefined;
    yield* Effect.forkScoped(
      serveMirrorMatch({
        onMessage: (listener) => {
          toWorker = listener;
        },
        postMessage: (message) => toHost(message),
      }),
    );

    const matcher = yield* mirrorMatchInProcess((listeners) => {
      toHost = listeners.onMessage;

      return { send: (message) => toWorker(message), kill: () => undefined };
    });

    const matches: (readonly string[])[] = [];

    const mirrors = yield* composeMirrors({
      kernel: {
        hostedServiceBaseUrl: "https://app.test",
        emit: () => undefined,
        runMode: { sendsNetwork: true },
      },
      account: { credential: fixedBearer("token-fixture") },
      openSocket: () =>
        Effect.succeed({
          socket: {
            arrivals: Stream.make(
              { text: frameText({ type: MIRROR_FRAME.HEADER, base: "a".repeat(40) }) },
              {
                text: frameText({
                  type: MIRROR_FRAME.MANIFEST,
                  files: [{ path: "file.txt", size: 5, hash }],
                }),
              },
              { close: TUNNEL_CLOSE.GONE },
            ),
            send: () => Effect.void,
          },
        }),
      platform: {
        folder,
        prefetchScript: SCRIPT_FAILS,
        worktreeScript: SCRIPT_FAILS,
        listScript: () => "printf 'file.txt\\0'",
        removeScript: SCRIPT_FAILS,
        matcher: {
          ...matcher,
          match: (root, listed, files) =>
            Effect.tap(matcher.match(root, listed, files), (asked) =>
              Effect.sync(() => matches.push(asked)),
            ),
        },
      },
      agentListed: () => ({ repository: null }),
      listDrawn: () => true,
      listings: Effect.succeed(Stream.never),
      recordProductEvent: () => undefined,
    });

    const openedAndClosed = Effect.gen(function* () {
      yield* mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE]({ agentId });

      while (yield* fileSystem.exists(path.join(folder, agentId))) yield* Effect.yieldNow;
    });

    yield* written("first");
    yield* openedAndClosed;
    yield* written("other");
    yield* openedAndClosed;

    expect(matches).toEqual([[], ["file.txt"]]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const standingMirror = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fileSystem.makeTempDirectoryScoped();
  const agentId = randomUUID();
  yield* fileSystem.makeDirectory(path.join(folder, agentId, "repository", ".git"), {
    recursive: true,
  });
  const opened = yield* Deferred.make<void>();
  const checking = yield* Deferred.make<void>();
  const checked = yield* Deferred.make<void>();
  let open = false;

  const mirrors = yield* composeMirrors({
    kernel: {
      hostedServiceBaseUrl: "https://app.test",
      emit: () => undefined,
      runMode: { sendsNetwork: true },
    },
    account: { credential: fixedBearer("token-fixture") },
    openSocket: () =>
      Effect.gen(function* () {
        open = true;
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            open = false;
          }),
        );
        yield* Deferred.succeed(opened, undefined);

        return { socket: { arrivals: Stream.never, send: () => Effect.void } };
      }),
    platform: {
      folder,
      prefetchScript: SCRIPT_FAILS,
      worktreeScript: SCRIPT_FAILS,
      listScript: SCRIPT_FAILS,
      removeScript: SCRIPT_FAILS,
    },
    agentListed: () => ({ repository: null }),
    listDrawn: () => true,
    listings: Effect.succeed(Stream.never),
    recordProductEvent: () => undefined,
  }).pipe(
    Effect.provideService(FileSystem.FileSystem, {
      ...fileSystem,
      exists: (file) =>
        Deferred.succeed(checking, undefined).pipe(
          Effect.andThen(Deferred.await(checked)),
          Effect.andThen(fileSystem.exists(file)),
        ),
    }),
  );

  return {
    opened,
    checking,
    checked,
    isOpen: () => open,
    reset: mirrors.reset,
    ensured: mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE]({ agentId }),
  };
});

it.effect("a reset closes an open mirror's tunnel", () =>
  Effect.gen(function* () {
    const mirror = yield* standingMirror;
    yield* Deferred.succeed(mirror.checked, undefined);
    yield* mirror.ensured;
    yield* Deferred.await(mirror.opened);
    expect(mirror.isOpen()).toBe(true);

    yield* mirror.reset;

    expect(mirror.isOpen()).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a reset ends a mirror still starting", () =>
  Effect.gen(function* () {
    const mirror = yield* standingMirror;
    const ensuring = yield* Effect.forkScoped(mirror.ensured);
    yield* Deferred.await(mirror.checking);
    const resetting = yield* Effect.forkScoped(mirror.reset);

    for (let turn = 0; turn < 10; turn += 1) yield* Effect.yieldNow;
    yield* Deferred.succeed(mirror.checked, undefined);
    yield* Fiber.await(ensuring);
    yield* Fiber.join(resetting);

    for (let turn = 0; turn < 10; turn += 1) yield* Effect.yieldNow;

    expect(mirror.isOpen()).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "a workspace's mirror makes a worktree per repository, and leaves out one it cannot",
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fileSystem.makeTempDirectoryScoped();
      const agentId = randomUUID();
      const base = "a".repeat(40);
      const written = yield* Deferred.make<void>();
      const counted: string[] = [];
      const file = { path: "readme.md", mode: "100644", bytes: Buffer.from("hello") } as const;

      const outside = {
        type: TUNNEL_FRAME.DATA,
        channel: 0,
        data: Buffer.from(
          JSON.stringify({ type: MIRROR_FRAME.HEADER, base, repository: "../.." }),
        ).toString("base64"),
      };

      const mirrors = yield* composeMirrors({
        kernel: {
          hostedServiceBaseUrl: "https://app.test",
          emit: () => undefined,
          runMode: { sendsNetwork: true },
        },
        account: { credential: fixedBearer("token-fixture") },
        openSocket: () =>
          Effect.succeed({
            socket: {
              arrivals: Stream.concat(
                Stream.make(
                  { text: JSON.stringify(outside) },
                  {
                    text: frameText({
                      type: MIRROR_FRAME.HEADER,
                      base,
                      repository: "acme/private",
                    }),
                  },
                  { text: frameText({ type: MIRROR_FRAME.HEADER, base, repository: "acme/api" }) },
                  { text: frameText({ type: MIRROR_FRAME.WORKSPACE }) },
                  {
                    text: frameText({
                      type: MIRROR_FRAME.FILE,
                      repository: "acme/private",
                      ...file,
                    }),
                  },
                  { text: frameText({ type: MIRROR_FRAME.FILE, repository: "acme/api", ...file }) },
                ),
                Stream.fromEffectDrain(
                  Effect.andThen(Deferred.succeed(written, undefined), Effect.never),
                ),
              ),
              send: () => Effect.void,
            },
          }),
        platform: {
          folder,
          prefetchScript: SCRIPT_FAILS,
          worktreeScript: ({ repository, worktree }) =>
            repository === "acme/api" ? `mkdir -p '${worktree}/.git'` : "exit 1",
          listScript: SCRIPT_FAILS,
          removeScript: SCRIPT_FAILS,
        },
        agentListed: () => ({ repository: null, cwd: "/workspace" }),
        listDrawn: () => true,
        listings: Effect.succeed(Stream.never),
        recordProductEvent: (name) => void counted.push(name),
      });

      const answer = yield* mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE]({ agentId });
      yield* Deferred.await(written);

      const workspace = path.join(folder, agentId, "workspace");
      expect(answer).toEqual({ folder: workspace });
      expect(yield* fileSystem.readDirectory(workspace)).toEqual(["acme"]);
      expect(yield* fileSystem.readDirectory(path.join(workspace, "acme"))).toEqual(["api"]);
      expect(
        yield* fileSystem.readFileString(path.join(workspace, "acme", "api", "readme.md")),
      ).toBe("hello");
      expect(counted).toEqual([PRODUCT_EVENT.MIRROR_FAIL, PRODUCT_EVENT.MIRROR_READY]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a workspace whose every clone failed is refused again, not opened empty", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const agentId = randomUUID();
    const base = "a".repeat(40);

    const mirrors = yield* composeMirrors({
      kernel: {
        hostedServiceBaseUrl: "https://app.test",
        emit: () => undefined,
        runMode: { sendsNetwork: true },
      },
      account: { credential: fixedBearer("token-fixture") },
      openSocket: () =>
        Effect.succeed({
          socket: {
            arrivals: Stream.make(
              { text: frameText({ type: MIRROR_FRAME.HEADER, base, repository: "acme/api" }) },
              { text: frameText({ type: MIRROR_FRAME.WORKSPACE }) },
            ),
            send: () => Effect.void,
          },
        }),
      platform: {
        folder,
        prefetchScript: SCRIPT_FAILS,
        worktreeScript: ({ worktree }) => `mkdir -p '${path.dirname(worktree)}'; exit 1`,
        listScript: SCRIPT_FAILS,
        removeScript: SCRIPT_FAILS,
      },
      agentListed: () => ({ repository: null, cwd: "/workspace" }),
      listDrawn: () => true,
      listings: Effect.succeed(Stream.never),
      recordProductEvent: () => undefined,
    });

    const ensured = Effect.exit(mirrors.methods[GATEWAY_METHOD.MIRRORS_ENSURE]({ agentId }));

    expect((yield* ensured)._tag).toBe("Failure");
    expect(yield* fileSystem.exists(path.join(folder, agentId, "workspace", "acme"))).toBe(true);
    expect((yield* ensured)._tag).toBe("Failure");
  }).pipe(Effect.provide(NodeServices.layer)),
);
