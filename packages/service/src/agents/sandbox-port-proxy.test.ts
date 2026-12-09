import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import {
  type AddressInfo,
  createServer as createNetServer,
  type Server as NetServer,
} from "node:net";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Predicate, Redacted } from "effect";
import type { TestContext } from "vitest";
import { WebSocketServer } from "ws";
import {
  openPortProxy,
  PORT_PROXY,
  PORT_PROXY_SOURCE,
  type PortProxy,
  PortProxyKey,
  proxyFetch,
  proxySocket,
} from "./sandbox-port-proxy.js";

const BEARER = "sandbox-bearer-0123456789abcdefghijklmnopq";

const UNAUTHORIZED = 401;

const OK = 200;

const EARLY_ANSWER = "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nearly";

function portOf(server: Server | NetServer): number {
  const address = server.address();
  assert.ok(address !== null && !Predicate.isString(address));

  return (address satisfies AddressInfo).port;
}

const listening = (server: Server | NetServer) =>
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

const runningProxy = (t: TestContext, written: boolean = true) =>
  Effect.gen(function* () {
    const directory = yield* Effect.promise(() => temporaryDirectory(t, "port-proxy-"));
    const bearerFile = join(directory, "bearer");

    if (written) writeFileSync(bearerFile, `${BEARER}\n`);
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

    return {
      bearerFile,
      with: (bearer: string): PortProxy => ({
        url: `http://127.0.0.1:${port}`,
        bearer: Redacted.make(bearer),
      }),
    };
  });

it.effect("the port proxy refuses a request and an upgrade without the sandbox's bearer", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const target = yield* upstream;
      const proxy = (yield* runningProxy(t)).with("not-the-sandbox-bearer");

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
        const proxy = (yield* runningProxy(t)).with(BEARER);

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

it.effect(
  "the port proxy refuses every caller until its bearer file is written, then admits it",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* upstream;
        const running = yield* runningProxy(t, false);
        const proxy = running.with(BEARER);

        const before = yield* proxyFetch(proxy, target, "/json/version");
        assert.equal(before.status, UNAUTHORIZED);

        writeFileSync(running.bearerFile, BEARER);
        const after = yield* proxyFetch(proxy, target, "/json/version");
        assert.equal(after.status, OK);
      }),
    ),
);

it.effect(
  "the service derives one bearer per boot and puts it in place on the box only as a 0600 file the start script names",
  () =>
    Effect.gen(function* () {
      const bearerFile = `/home/sandbox/${PORT_PROXY.BEARER_FILE}`;

      const sandbox = memorySandbox({
        run: () => ({ exitCode: 0, stdout: `${bearerFile}\n`, stderr: "" }),
      });

      const record = sandbox.stand({ name: "agent-sandbox-port-proxy" });
      const boot = { name: record.name, running: record.running };

      const opened = yield* openPortProxy(sandbox.service, boot);
      const reopened = yield* openPortProxy(sandbox.service, boot);
      const rebooted = sandbox.stand({ name: record.name });

      const woken = yield* openPortProxy(sandbox.service, {
        name: rebooted.name,
        running: rebooted.running,
      });

      const bearer = Redacted.value(opened.bearer);
      assert.equal(Redacted.value(reopened.bearer), bearer);
      assert.notEqual(Redacted.value(woken.bearer), bearer);

      assert.deepEqual(
        sandbox.state.files.map(({ file }) => ({
          placedAt: sandbox.state.commands
            .find(({ ask }) => ask.command === "mv" && ask.args.includes(file.path))
            ?.ask.args.at(-1),
          mode: file.mode,
          contents: new TextDecoder().decode(file.contents),
        })),
        [bearer, bearer, Redacted.value(woken.bearer)].map((contents) => ({
          placedAt: bearerFile,
          mode: 0o600,
          contents,
        })),
      );

      assert.ok(sandbox.state.commands.every(({ ask }) => !ask.args.join(" ").includes(bearer)));
    }).pipe(Effect.provideService(PortProxyKey, Redacted.make("fixture-auth-secret-0123456789"))),
);

it.effect("the port proxy drops its upstream request once the caller leaves", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const left = Promise.withResolvers<void>();

      const target = yield* listening(
        createServer((request, response) => {
          request.socket.once("close", () => left.resolve());
          response.writeHead(OK, { "content-type": "text/event-stream" });
          response.write("data: first\n\n");
        }),
      );

      const proxy = (yield* runningProxy(t)).with(BEARER);
      const leaving = new AbortController();

      const answer = yield* Effect.promise(() =>
        fetch(`${proxy.url}/events`, {
          headers: {
            [PORT_PROXY.AUTH_HEADER]: BEARER,
            [PORT_PROXY.TARGET_HEADER]: String(target),
          },
          signal: leaving.signal,
        }),
      );

      const reader = answer.body?.getReader();
      assert.ok(reader !== undefined);
      yield* Effect.promise(() => reader.read());
      leaving.abort();

      yield* Effect.promise(() => left.promise);
    }),
  ),
);

it.effect("the port proxy drops its upstream request once the caller leaves mid-upload", (t) =>
  Effect.scoped(
    Effect.gen(function* () {
      const left = Promise.withResolvers<void>();

      const target = yield* listening(
        createNetServer((socket) => {
          socket.once("close", () => left.resolve());
          socket.once("data", () => socket.write(EARLY_ANSWER));
        }),
      );

      const proxy = (yield* runningProxy(t)).with(BEARER);

      yield* Effect.promise(
        () =>
          new Promise<void>((answered) => {
            const uploading = request(new URL("/upload", proxy.url), {
              method: "POST",
              headers: {
                [PORT_PROXY.AUTH_HEADER]: BEARER,
                [PORT_PROXY.TARGET_HEADER]: String(target),
              },
            });

            uploading.on("error", () => undefined);
            uploading.on("response", (answer) => {
              answer.resume();
              answer.on("end", () => {
                uploading.destroy();
                answered();
              });
            });
            uploading.write("first part");
          }),
      );

      yield* Effect.promise(() => left.promise);
    }),
  ),
);
