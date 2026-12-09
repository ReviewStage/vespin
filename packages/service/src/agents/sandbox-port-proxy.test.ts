import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Predicate, Redacted } from "effect";
import type { TestContext } from "vitest";
import { WebSocketServer } from "ws";
import {
  PORT_PROXY,
  PORT_PROXY_SOURCE,
  type PortProxy,
  proxyFetch,
  proxySocket,
} from "./sandbox-port-proxy.js";

const BEARER = "sandbox-bearer-0123456789abcdefghijklmnopq";

const UNAUTHORIZED = 401;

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

const upstream = Effect.gen(function* () {
  const server = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        host: request.headers.host,
        authorization: request.headers.authorization,
        proxyAuth: request.headers[PORT_PROXY.AUTH_HEADER],
      }),
    );
  });

  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket) => socket.on("message", (data) => socket.send(String(data))));
  yield* Effect.addFinalizer(() => Effect.sync(() => sockets.close()));

  return yield* listening(server);
});

const freePort = Effect.scoped(listening(createServer()));

const answers = async (port: number): Promise<void> => {
  while (true) {
    const reached = await fetch(`http://127.0.0.1:${port}/`).then(
      () => true,
      () => false,
    );

    if (reached) return;
    await new Promise((done) => setImmediate(done));
  }
};

const runningProxy = (t: TestContext) =>
  Effect.gen(function* () {
    const directory = yield* Effect.promise(() => temporaryDirectory(t, "port-proxy-"));
    const bearerFile = join(directory, "bearer");
    writeFileSync(bearerFile, `${BEARER}\n`);
    const port = yield* freePort;

    yield* Effect.acquireRelease(
      Effect.sync(
        (): ChildProcess =>
          spawn(
            process.execPath,
            ["-e", PORT_PROXY_SOURCE, String(port), bearerFile, "fixture-mark"],
            {
              stdio: "ignore",
            },
          ),
      ),
      (child) => Effect.sync(() => child.kill()),
    );
    yield* Effect.promise(() => answers(port));

    return (bearer: string): PortProxy => ({
      url: `http://127.0.0.1:${port}`,
      bearer: Redacted.make(bearer),
    });
  });

it.effect("the port proxy refuses a request and an upgrade without the sandbox's bearer", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const target = yield* upstream;
      const proxy = (yield* runningProxy(t))("not-the-sandbox-bearer");

      const answer = yield* proxyFetch(proxy, target, "/json/version");
      assert.equal(answer.status, UNAUTHORIZED);

      const refused = yield* Effect.flip(Effect.scoped(proxySocket(proxy, target, "/devtools")));
      assert.equal(refused.status, UNAUTHORIZED);
    }),
  ),
);

it.effect(
  "the port proxy forwards a request, its own Authorization, and an upgrade to the port its header names",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* upstream;
        const proxy = (yield* runningProxy(t))(BEARER);

        const answer = yield* proxyFetch(proxy, target, "/json/version");
        const body = yield* Effect.promise(() => answer.json());
        assert.deepEqual(body, { host: `127.0.0.1:${target}` });

        const appAnswer = yield* Effect.promise(() =>
          fetch(`${proxy.url}/api/me`, {
            headers: {
              authorization: "Bearer app-session",
              [PORT_PROXY.AUTH_HEADER]: BEARER,
              [PORT_PROXY.TARGET_HEADER]: String(target),
            },
          }).then((answered) => answered.json()),
        );

        assert.deepEqual(appAnswer, {
          host: `127.0.0.1:${target}`,
          authorization: "Bearer app-session",
        });

        const socket = yield* proxySocket(proxy, target, "/devtools/browser/fixture");
        socket.resume();

        const echoed = yield* Effect.promise(
          () =>
            new Promise<string>((done) => {
              socket.once("message", (data) => done(String(data)));
              socket.send("Target.getTargets");
            }),
        );

        assert.equal(echoed, "Target.getTargets");
      }),
    ),
);

it.effect("a path naming another host never leaves the proxy's origin with its bearer", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const foreign = yield* upstream;
      const proxy: PortProxy = {
        url: `http://127.0.0.1:${yield* freePort}`,
        bearer: Redacted.make(BEARER),
      };
      const elsewhere = `//127.0.0.1:${foreign}/json/version`;

      const fetched = yield* Effect.flip(proxyFetch(proxy, foreign, elsewhere));
      assert.equal(fetched.detail, "the path left the proxy's origin");

      const opened = yield* Effect.flip(Effect.scoped(proxySocket(proxy, foreign, elsewhere)));
      assert.equal(opened.detail, "the path left the proxy's origin");
    }),
  ),
);
