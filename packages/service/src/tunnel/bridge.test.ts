import assert from "node:assert/strict";
import { type ChildProcess, execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, connect, createServer, type Server } from "node:net";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { MIRROR_FRAME, mirrorFrameSchema } from "@repo/features/sandbox-mirror-wire";
import { TUNNEL_KIND } from "@repo/features/sandbox-tunnel-wire";
import { temporaryDirectory } from "@repo/wire/testing";
import { Deferred, Effect, Predicate, Schema } from "effect";
import type { TestContext } from "vitest";
import { WebSocket } from "ws";
import {
  startTunnelBridge,
  TUNNEL_BRIDGE,
  TUNNEL_BRIDGE_SOURCE,
  tunnelBridgePath,
  tunnelBridgeStarted,
} from "./bridge.js";

const ECHOED_BYTES = 70_000;

const START_TRIES = 300;

const readDataFrame = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ type: Schema.Literal("data"), channel: Schema.Int, data: Schema.String }),
  ),
);

function portOf(server: Server): number {
  const address = server.address();
  assert.ok(address !== null && !Predicate.isString(address));

  return (address satisfies AddressInfo).port;
}

const listening = (server: Server) =>
  Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done(portOf(server)))),
    ),
    () => Effect.promise(() => new Promise<void>((done) => server.close(() => done()))),
  );

const echo = listening(createServer((socket) => socket.pipe(socket)));

const freePort = Effect.scoped(listening(createHttpServer()));

const answers = async (port: number): Promise<void> => {
  for (let tries = 0; tries < START_TRIES; tries += 1) {
    const reached = await fetch(`http://127.0.0.1:${port}/`).then(
      (answer) => answer.headers.has(TUNNEL_BRIDGE.MARK_HEADER),
      () => false,
    );

    if (reached) return;
    await new Promise((done) => setTimeout(done, 10));
  }

  assert.fail(`the tunnel bridge never answered on ${port}`);
};

const runningBridge = (t: TestContext, root?: string) =>
  Effect.gen(function* () {
    const directory = yield* Effect.promise(() => temporaryDirectory(t, "tunnel-bridge-"));
    const script = join(directory, "tunnel-bridge.cjs");
    writeFileSync(script, TUNNEL_BRIDGE_SOURCE);
    const port = yield* freePort;

    const child = yield* Effect.acquireRelease(
      Effect.sync(
        (): ChildProcess =>
          spawn(
            process.execPath,
            [script, TUNNEL_BRIDGE.MODE.SERVE, String(port), root ?? directory, "fixture-mark"],
            { stdio: "ignore" },
          ),
      ),
      (child) => Effect.sync(() => child.kill()),
    );

    yield* Effect.promise(() => answers(port));

    return { port, pid: child.pid };
  });

const opened = (address: string) =>
  Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ socket: WebSocket; said: () => Promise<string> }>((done, fail) => {
          const socket = new WebSocket(address);
          const heard: string[] = [];
          const waiting: ((frame: string) => void)[] = [];

          socket.on("message", (data) => {
            const frame = String(data);
            const next = waiting.shift();

            if (next === undefined) heard.push(frame);
            else next(frame);
          });

          const said = () =>
            new Promise<string>((take) => {
              const held = heard.shift();

              if (held === undefined) waiting.push(take);
              else take(held);
            });

          socket.once("open", () => done({ socket, said }));
          socket.once("error", fail);
        }),
    ),
    ({ socket }) => Effect.sync(() => socket.close()),
  );

it.effect("the tunnel bridge carries a channel's bytes to the forwarded port and back", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const target = yield* echo;
      const { port: bridge } = yield* runningBridge(t);

      const path = tunnelBridgePath({ kind: TUNNEL_KIND.PORT_FORWARD, port: target });
      const { socket, said } = yield* opened(`ws://127.0.0.1:${bridge}${path}`);

      assert.equal(yield* Effect.promise(said), JSON.stringify({ bridge: "ready" }));
      const sent = randomBytes(ECHOED_BYTES);
      socket.send(JSON.stringify({ type: "open", channel: 7 }));
      socket.send(JSON.stringify({ type: "data", channel: 7, data: sent.toString("base64") }));

      const echoed = yield* Effect.promise(async () => {
        const parts: Buffer[] = [];

        for (let size = 0; size < ECHOED_BYTES; ) {
          const frame = readDataFrame(await said());
          assert.equal(frame.channel, 7);
          const bytes = Buffer.from(frame.data, "base64");
          parts.push(bytes);
          size += bytes.length;
        }

        return Buffer.concat(parts);
      });

      assert.ok(echoed.equals(sent));
    }),
  ),
);

const readMirrored = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.toEncoded(mirrorFrameSchema)),
);

const mirrorSaid = (frame: string) =>
  readMirrored(Buffer.from(readDataFrame(frame).data, "base64").toString("utf8"));

function clonedRepository(origin: string, folder: string): void {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args], {
      cwd,
      stdio: "ignore",
    });

  mkdirSync(origin, { recursive: true });
  git(origin, "init", "--quiet", "--initial-branch=main");
  writeFileSync(join(origin, "readme.md"), origin);
  git(origin, "add", "readme.md");
  git(origin, "commit", "--quiet", "-m", "First");
  mkdirSync(join(folder, ".."), { recursive: true });
  git(origin, "clone", "--quiet", origin, folder);
}

it.effect("a workspace's mirror tells each repository apart, one that lands later included", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const home = yield* Effect.promise(() => temporaryDirectory(t, "tunnel-bridge-workspace-"));
      const root = join(home, "workspace");
      clonedRepository(join(home, "origin-api"), join(root, "acme", "api"));
      clonedRepository(join(home, "origin-web"), join(root, "acme", "web.copying"));
      mkdirSync(join(root, "acme", "empty", ".git"), { recursive: true });
      const { port: bridge } = yield* runningBridge(t, root);
      const path = tunnelBridgePath({ kind: TUNNEL_KIND.MIRROR, workspace: true });
      const { socket, said } = yield* opened(`ws://127.0.0.1:${bridge}${path}`);
      const next = Effect.map(Effect.promise(said), mirrorSaid);

      assert.equal(yield* Effect.promise(said), JSON.stringify({ bridge: "ready" }));
      socket.send(JSON.stringify({ type: "open", channel: 0 }));

      const told = [yield* next, yield* next, yield* next];
      assert.deepEqual(
        told.map((frame) => [frame.type, "repository" in frame ? frame.repository : undefined]),
        [
          [MIRROR_FRAME.HEADER, "acme/api"],
          [MIRROR_FRAME.MANIFEST, "acme/api"],
          [MIRROR_FRAME.WORKSPACE, undefined],
        ],
      );

      const request = { type: MIRROR_FRAME.REQUEST, repository: "acme/api", paths: ["readme.md"] };
      const data = Buffer.from(JSON.stringify(request)).toString("base64");
      socket.send(JSON.stringify({ type: "data", channel: 0, data }));
      const file = yield* next;
      assert.ok(file.type === MIRROR_FRAME.FILE);
      assert.equal(file.repository, "acme/api");
      assert.equal(Buffer.from(file.bytes, "base64").toString("utf8"), join(home, "origin-api"));

      renameSync(join(root, "acme", "web.copying"), join(root, "acme", "web"));
      const landed = yield* next;
      assert.ok(landed.type === MIRROR_FRAME.HEADER);
      assert.equal(landed.repository, "acme/web");
      assert.equal((yield* next).type, MIRROR_FRAME.MANIFEST);

      clonedRepository(join(home, "origin-dot"), join(root, "acme", ".github"));
      const dotted = yield* next;
      assert.ok(dotted.type === MIRROR_FRAME.HEADER);
      assert.equal(dotted.repository, "acme/.github");
      assert.equal((yield* next).type, MIRROR_FRAME.MANIFEST);

      clonedRepository(join(home, "origin-late"), join(home, "late"));
      cpSync(join(home, "late", ".git"), join(root, "acme", "empty", ".git"), { recursive: true });
      const filled = yield* next;
      assert.ok(filled.type === MIRROR_FRAME.HEADER);
      assert.equal(filled.repository, "acme/empty");
      assert.equal((yield* next).type, MIRROR_FRAME.MANIFEST);

      rmSync(join(root, "acme", "web"), { recursive: true });
      yield* Effect.promise(() => new Promise((done) => setTimeout(done, 1_500)));
      writeFileSync(join(root, "acme", "api", "after.md"), "still mirrored");
      let after = yield* next;

      while (after.type === MIRROR_FRAME.DELETE) after = yield* next;
      assert.ok(after.type === MIRROR_FRAME.FILE);
      assert.equal(after.repository, "acme/api");
      assert.equal(after.path, "after.md");
    }),
  ),
);

const childrenOf = (pid: number | undefined) =>
  spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean);

const mirrorsLeft = async (pid: number | undefined, wanted: number): Promise<number> => {
  for (let tries = 0; tries < START_TRIES && childrenOf(pid).length !== wanted; tries += 1) {
    await new Promise((done) => setTimeout(done, 10));
  }

  return childrenOf(pid).length;
};

const LEAVING = [
  { how: "with a close frame", leave: (socket: WebSocket) => socket.close() },
  { how: "with no close frame", leave: (socket: WebSocket) => socket.terminate() },
];

for (const { how, leave } of LEAVING) {
  it.effect(`a mirror ends when its connection ends ${how}`, (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const home = yield* Effect.promise(() => temporaryDirectory(t, "tunnel-bridge-left-"));
        const root = join(home, "clone");
        clonedRepository(join(home, "origin"), root);
        const { port, pid } = yield* runningBridge(t, root);
        const path = tunnelBridgePath({ kind: TUNNEL_KIND.MIRROR, workspace: false });
        const { socket, said } = yield* opened(`ws://127.0.0.1:${port}${path}`);

        assert.equal(yield* Effect.promise(said), JSON.stringify({ bridge: "ready" }));
        socket.send(JSON.stringify({ type: "open", channel: 0 }));
        assert.equal(mirrorSaid(yield* Effect.promise(said)).type, MIRROR_FRAME.HEADER);
        assert.equal(mirrorSaid(yield* Effect.promise(said)).type, MIRROR_FRAME.MANIFEST);
        assert.equal(yield* Effect.promise(() => mirrorsLeft(pid, 1)), 1);

        leave(socket);
        assert.equal(yield* Effect.promise(() => mirrorsLeft(pid, 0)), 0);
      }),
    ),
  );
}

it.effect("a forward ends with its connection, once what it had written has arrived", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const sent = randomBytes(ECHOED_BYTES);
      const dropped = yield* Deferred.make<void>();

      const target = yield* listening(
        createServer((socket) => {
          socket.on("close", () => Effect.runSync(Deferred.succeed(dropped, undefined)));
          socket.write(sent);
        }),
      );

      const { port } = yield* runningBridge(t);
      const path = tunnelBridgePath({ kind: TUNNEL_KIND.PORT_FORWARD, port: target });

      const socket = yield* Effect.acquireRelease(
        Effect.sync(() => connect({ port, host: "127.0.0.1", allowHalfOpen: true })),
        (each) => Effect.sync(() => each.destroy()),
      );

      const open = Buffer.from(JSON.stringify({ type: "open", channel: 7 }));

      socket.write(
        `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\n\r\n`,
      );
      socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | open.length, 0, 0, 0, 0]), open]));

      const heard = yield* Effect.promise(async () => {
        let text = "";

        for await (const chunk of socket) {
          text += String(chunk);

          if (text.includes('"type":"data"')) socket.end();
        }

        return text;
      });

      yield* Deferred.await(dropped);

      const parts = [...heard.matchAll(/"data":"([^"]*)"/gu)].map(([, data]) =>
        Buffer.from(String(data), "base64"),
      );

      assert.ok(parts.length > 0);
      const arrived = Buffer.concat(parts);
      assert.ok(arrived.equals(sent.subarray(0, arrived.length)));
    }),
  ),
);

it.effect.runIf(process.platform === "linux")(
  "the bridge's start never takes another build's bridge on its port for its own",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const home = yield* Effect.promise(() => temporaryDirectory(t, "tunnel-bridge-home-"));

        const stale = yield* listening(
          createHttpServer((_request, response) =>
            response.writeHead(426, { [TUNNEL_BRIDGE.MARK_HEADER]: "1" }).end(),
          ),
        );

        const ask = startTunnelBridge("/workspace/repository");

        const args = ask.args.map((arg) =>
          arg === String(TUNNEL_BRIDGE.PORT) ? String(stale) : arg,
        );

        const run = yield* Effect.promise(
          () =>
            new Promise<{ exitCode: number; stdout: string; stderr: string }>((done) => {
              const child = execFile(
                ask.command,
                args,
                { env: { ...process.env, HOME: home } },
                (_failure, stdout, stderr) =>
                  done({ exitCode: child.exitCode ?? -1, stdout, stderr }),
              );
            }),
        );

        assert.equal(tunnelBridgeStarted(run), false);
        assert.match(run.stderr, /the tunnel bridge did not start/u);
      }),
    ),
);
