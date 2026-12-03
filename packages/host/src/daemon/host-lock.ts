import { randomBytes } from "node:crypto";
import net from "node:net";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Duration, Effect, Option, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { Reporter } from "../effect/seams.js";

const LOCK_NAME = "daemon.lock";

const SETTLE = Duration.millis(250);

const SOCKET_NAME = /^daemon-[0-9a-f]+\.sock$/u;

const TRIES = 3;

export const HOST_LOCK = { TAKEN: "taken", HELD: "held", UNLOCKED: "unlocked" } as const;

const answers = (path: string) =>
  Effect.callback<boolean>((resume) => {
    const socket = net.connect(path);
    socket.once("connect", () => {
      socket.destroy();
      resume(Effect.succeed(true));
    });
    socket.once("error", (error: NodeJS.ErrnoException) => {
      socket.destroy();
      resume(Effect.succeed(error.code !== "ECONNREFUSED" && error.code !== "ENOENT"));
    });
  });

const listening = (path: string) =>
  Effect.acquireRelease(
    Effect.callback<Option.Option<net.Server>>((resume) => {
      const server = net.createServer((socket) => socket.destroy());
      server.once("error", () => resume(Effect.succeed(Option.none())));
      server.listen(path, () => {
        server.unref();
        resume(Effect.succeed(Option.some(server)));
      });
    }),
    (server) =>
      Option.match(server, {
        onNone: () => Effect.void,
        onSome: (open) =>
          Effect.callback<void>((resume) => void open.close(() => resume(Effect.void))),
      }),
  );

export const hostLockTaken = Effect.fnUntraced(function* (stateRoot: string) {
  const { report } = yield* Reporter;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const lock = path.join(stateRoot, LOCK_NAME);
  const own = path.join(stateRoot, `daemon-${randomBytes(6).toString("hex")}.sock`);

  const inode = (at: string) =>
    Effect.map(Effect.option(fileSystem.stat(at)), (info) =>
      Option.getOrUndefined(Option.flatMap(info, (read) => read.ino)),
    );

  const unlocked = (why: string) =>
    Effect.sync(() => {
      report(`${PRODUCT_NAME} host: could not lock ${stateRoot} (${why}), so it runs without it.`);

      return HOST_LOCK.UNLOCKED;
    });

  if (
    Option.isNone(
      yield* Effect.option(fileSystem.makeDirectory(stateRoot, { recursive: true, mode: 0o700 })),
    )
  ) {
    return yield* unlocked("its folder could not be made");
  }

  const server = yield* listening(own);

  if (Option.isNone(server)) return yield* unlocked("no socket could be made there");
  const ownInode = yield* inode(own);

  if (ownInode === undefined) return yield* unlocked("its socket could not be read");

  for (let tried = 0; tried < TRIES; tried += 1) {
    const linked = yield* Effect.option(fileSystem.link(own, lock));

    if (Option.isNone(linked)) {
      if (yield* answers(lock)) return HOST_LOCK.HELD;
      yield* Effect.ignore(fileSystem.remove(lock, { force: true }));
      continue;
    }

    yield* Effect.sleep(SETTLE);

    if ((yield* inode(lock)) === ownInode) {
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          if ((yield* inode(lock)) === ownInode) {
            yield* Effect.ignore(fileSystem.remove(lock, { force: true }));
          }
        }),
      );

      for (const name of yield* Effect.orElseSucceed(
        fileSystem.readDirectory(stateRoot),
        () => [],
      )) {
        const at = path.join(stateRoot, name);

        if (!SOCKET_NAME.test(name) || at === own || (yield* answers(at))) continue;
        yield* Effect.ignore(fileSystem.remove(at, { force: true }));
      }

      return HOST_LOCK.TAKEN;
    }

    if (yield* answers(lock)) return HOST_LOCK.HELD;
  }

  return HOST_LOCK.HELD;
});
