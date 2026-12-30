import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, request, type Server } from "node:http";
import {
  type AddressInfo,
  createServer as createNetServer,
  type Server as NetServer,
} from "node:net";
import { dirname, join } from "node:path";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { SESSION_CLAIM, withSessionClaim } from "@repo/database/models/session-claims";
import { getTestDB } from "@repo/database/testing";
import {
  SANDBOX_CALL,
  SANDBOX_GIT_CREDENTIAL,
  SANDBOX_PORT_AUTH,
  SandboxPlanLimit,
  type SandboxService,
} from "@repo/sandbox";
import { MEMORY_PORT_ACCESS, memorySandbox } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Deferred, Duration, Effect, Exit, Fiber, Predicate, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { expect, type TestContext } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { droppedPortProxy, heldPortProxy, sessionRouteLock } from "./held-port-proxy.js";
import {
  openPortProxy,
  PORT_PROXY,
  PORT_PROXY_SOURCE,
  type PortProxy,
  PortProxyKey,
  type PortRouteLock,
  portProxyHeaders,
  proxiedOver,
  proxyFetch,
  proxyRequest,
  proxySocket,
} from "./sandbox-port-proxy.js";

const BEARER = "sandbox-bearer-0123456789abcdefghijklmnopq";

const UNAUTHORIZED = 401;

const HEARD_ASK = "headers?";

const OK = 200;

const TCP_ESTABLISHED = "01";

const KEEP_ALIVE_TIMER = "02";

const CLOCK_TICKS = 100;

const CLAIM_STEP = Duration.millis(10);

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
        appAuth: request.headers[PORT_PROXY.APP_AUTH_HEADER],
        proxyAuth: request.headers[PORT_PROXY.AUTH_HEADER],
      }),
    );
  });

  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket, asked) =>
    socket.on("message", (data) =>
      socket.send(
        String(data) === HEARD_ASK
          ? JSON.stringify({
              authorization: asked.headers.authorization,
              appAuth: asked.headers[PORT_PROXY.APP_AUTH_HEADER],
            })
          : String(data),
      ),
    ),
  );
  yield* Effect.addFinalizer(() => Effect.sync(() => sockets.close()));

  return yield* listening(server);
});

const unlocked: PortRouteLock = (rotation) => rotation;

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
    const bearerFile = join(directory, PORT_PROXY.BEARER_FILE);
    mkdirSync(dirname(bearerFile), { recursive: true });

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
      directory,
      bearerFile,
      port,
      with: (bearer: string): PortProxy => ({
        url: `http://127.0.0.1:${port}`,
        bearer: Redacted.make(bearer),
        routeToken: undefined,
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
        routeToken: undefined,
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
        run: () => ({ exitCode: 0, stdout: `\n\n${bearerFile}\n`, stderr: "" }),
      });

      const record = sandbox.stand({ name: "agent-sandbox-port-proxy" });
      const boot = { name: record.name, running: record.running };

      const opened = yield* openPortProxy(sandbox.service, boot, unlocked);
      const reopened = yield* openPortProxy(sandbox.service, boot, unlocked);
      const rebooted = sandbox.stand({ name: record.name });

      const woken = yield* openPortProxy(
        sandbox.service,
        { name: rebooted.name, running: rebooted.running },
        unlocked,
      );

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

const quietTimer = (port: number): string | undefined =>
  readFileSync("/proc/net/tcp", "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/u))
    .find(
      ([, local, , state]) =>
        local?.endsWith(`:${port.toString(16).toUpperCase().padStart(4, "0")}`) === true &&
        state === TCP_ESTABLISHED,
    )?.[5];

it.effect.runIf(process.platform === "linux")(
  "the port proxy has the kernel probe a quiet connection, so one nobody holds any more ends",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* upstream;
        const proxy = yield* runningProxy(t);
        yield* proxySocket(proxy.with(BEARER), target, "/");
        const [timer, left] = quietTimer(proxy.port)?.split(":") ?? [];

        assert.equal(timer, KEEP_ALIVE_TIMER);
        const seconds = Number.parseInt(String(left), 16) / CLOCK_TICKS;
        assert.ok(seconds > 0 && seconds <= Duration.toSeconds(PORT_PROXY.KEEP_ALIVE));
      }),
    ),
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

const instaboxGateway = (
  proxyPort: number,
  admits: (authorization: string | undefined) => boolean,
) =>
  listening(
    createServer((asked, answer) => {
      if (!admits(asked.headers.authorization)) return void answer.writeHead(UNAUTHORIZED).end();

      const forwarded = request(
        {
          host: "127.0.0.1",
          port: proxyPort,
          method: asked.method,
          path: asked.url,
          headers: asked.headers,
        },
        (answered) => {
          answer.writeHead(answered.statusCode ?? OK, answered.headers);
          answered.pipe(answer);
        },
      );

      asked.pipe(forwarded);
    }),
  );

const instaboxBox = (t: TestContext, routeLocked: PortRouteLock = unlocked) =>
  Effect.gen(function* () {
    const box = yield* runningProxy(t, false);
    const revoked = new Set<string>();
    const routeFile = join(dirname(box.bearerFile), "route-token");

    const sandbox = memorySandbox(
      {
        routedAt: () => `http://127.0.0.1:${gateway}`,
        run: ({ ask }) => {
          if (ask.command === "bash") {
            const kept = existsSync(routeFile) ? readFileSync(routeFile, "utf8") : "";

            return { exitCode: 0, stdout: `${kept}\n\n${box.bearerFile}\n`, stderr: "" };
          }

          if (ask.command === "mv") {
            const [, , staged = "", placed = ""] = ask.args;
            const file = sandbox.state.files.findLast(({ file }) => file.path === staged);
            writeFileSync(placed, file?.file.contents ?? new Uint8Array());
          }

          if (ask.command !== "cat") return undefined;

          try {
            return {
              exitCode: 0,
              stdout: readFileSync(ask.args.at(-1) ?? "", "utf8"),
              stderr: "",
            };
          } catch {
            return { exitCode: 1, stdout: "", stderr: "" };
          }
        },
      },
      { portAuth: SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE },
    );

    const minted = () => sandbox.state.published.flatMap(({ token }) => token ?? []);

    const gateway = yield* instaboxGateway(box.port, (authorization) => {
      const standing = minted().at(-1);

      return (
        standing !== undefined && !revoked.has(standing) && authorization === `Bearer ${standing}`
      );
    });

    const record = sandbox.stand({ name: `agent-sandbox-instabox-${randomUUID()}` });

    return {
      box,
      sandbox,
      record,
      revoked,
      minted,
      routeFile,
      open: () =>
        openPortProxy(sandbox.service, { name: record.name, running: record.running }, routeLocked),
    };
  });

const hostReached = (proxy: PortProxy, target: number) =>
  Effect.flatMap(proxyFetch(proxy, target, "/json/version"), (answer) =>
    Effect.promise(async () => (await answer.json()).host),
  );

const FIXTURE_KEY = Redacted.make("fixture-auth-secret-0123456789");

const settledUnderClaims = <A, E>(fiber: Fiber.Fiber<A, E>) =>
  Effect.gen(function* () {
    while (fiber.pollUnsafe() === undefined) {
      yield* TestClock.adjust(SESSION_CLAIM.RENEW);
      yield* TestClock.withLive(Effect.sleep(CLAIM_STEP));
    }

    return yield* Fiber.await(fiber);
  });

it.effect(
  "an Instabox box never publishes its port proxy, and a refused private route is rotated once, only under the session's claim",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const sessionId = `wrun_${randomUUID()}`;
        const routeLocked = sessionRouteLock(sessionId, yield* Effect.context<DatabaseServices>());
        const target = yield* upstream;
        const instabox = yield* instaboxBox(t, routeLocked);

        const opened = yield* instabox.open();
        assert.equal(yield* hostReached(opened, target), `127.0.0.1:${target}`);

        instabox.revoked.add(instabox.minted().at(-1) ?? "");
        const refused = yield* proxyFetch(opened, target, "/json/version");
        assert.equal(refused.status, UNAUTHORIZED);

        const release = yield* Deferred.make<void>();
        const claimed = yield* Deferred.make<void>();

        const holder = yield* Effect.forkChild(
          withSessionClaim(
            sessionId,
            Effect.andThen(Deferred.succeed(claimed, undefined), Deferred.await(release)),
          ),
        );

        yield* Deferred.await(claimed);

        const whileClaimed = yield* settledUnderClaims(yield* Effect.forkChild(instabox.open()));
        const mintedWhileClaimed = instabox.minted().length;

        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(holder);

        const rotated = yield* instabox.open();
        const reread = yield* instabox.open();
        assert.equal(yield* hostReached(reread, target), `127.0.0.1:${target}`);

        assert.deepEqual(
          { whileClaimed: Exit.isFailure(whileClaimed), mintedWhileClaimed },
          { whileClaimed: true, mintedWhileClaimed: 1 },
        );

        assert.deepEqual(
          instabox.sandbox.state.published.map(({ port, access }) => ({ port, access })),
          [PORT_PROXY.PORT, PORT_PROXY.PORT].map((port) => ({
            port,
            access: MEMORY_PORT_ACCESS.PRIVATE,
          })),
        );
        const newest = instabox.minted().at(-1);
        assert.equal(Redacted.value(reread.routeToken ?? Redacted.make("")), newest);
        assert.equal(Redacted.value(rotated.routeToken ?? Redacted.make("")), newest);

        const tokens = instabox.minted();
        assert.ok(
          instabox.sandbox.state.commands.every(({ ask }) =>
            tokens.every((token) => !ask.args.join(" ").includes(token)),
          ),
        );
      }),
    ).pipe(Effect.provideService(PortProxyKey, FIXTURE_KEY), Effect.provide(getTestDB())),
);

it.effect(
  "a box whose start answers out of shape is refused, and nothing it said is repeated or run",
  () =>
    Effect.gen(function* () {
      const bearerFile = `/home/sandbox/${PORT_PROXY.BEARER_FILE}`;
      const said = "said-by-the-box";

      const answers = [
        bearerFile,
        `\n${said}\n${bearerFile}`,
        `\n\n/home/$(${said})/${PORT_PROXY.BEARER_FILE}`,
        `\n\n/home/${said}/elsewhere`,
        `${said.repeat(2_000)}\n\n${bearerFile}`,
      ];

      for (const stdout of answers) {
        const sandbox = memorySandbox({ run: () => ({ exitCode: 0, stdout, stderr: said }) });
        const { name, running } = sandbox.stand({ name: `agent-sandbox-hostile-${randomUUID()}` });

        const refused = yield* Effect.flip(
          openPortProxy(sandbox.service, { name, running }, unlocked),
        );

        assert.equal(refused.message, "the sandbox's port proxy refused: the proxy did not start");
        assert.equal(sandbox.state.commands.length, 1);
        assert.equal(sandbox.state.files.length, 0);
      }
    }).pipe(Effect.provideService(PortProxyKey, FIXTURE_KEY)),
);

const scriptedBox = (t: TestContext) =>
  Effect.gen(function* () {
    const home = yield* Effect.promise(() => temporaryDirectory(t, "port-proxy-home-"));
    const port = yield* freePort;
    const state = join(home, PORT_PROXY.STATE_DIRECTORY);

    const sandbox = memorySandbox(
      {
        routedAt: () => `http://127.0.0.1:${port}`,
        run: ({ ask }) => {
          const ran = spawnSync(
            ask.command,
            ask.args.map((arg) => (arg === String(PORT_PROXY.PORT) ? String(port) : arg)),
            { encoding: "utf8", env: { ...process.env, HOME: home } },
          );

          return { exitCode: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr };
        },
      },
      { portAuth: SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE },
    );

    const service: SandboxService = {
      ...sandbox.service,
      gitCredential: SANDBOX_GIT_CREDENTIAL.HEADER_FILE,
      writeFiles: (target, files) =>
        Effect.andThen(
          sandbox.service.writeFiles(target, files),
          Effect.sync(() => {
            for (const { path, contents, mode } of files) writeFileSync(path, contents, { mode });
          }),
        ),
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => process.kill(Number(readFileSync(join(state, "pid"), "utf8")))),
    );

    const { name, running } = sandbox.stand({ name: `agent-sandbox-scripted-${randomUUID()}` });

    return {
      state,
      open: Effect.gen(function* () {
        const before = {
          commands: sandbox.state.commands.length,
          files: sandbox.state.files.length,
          routes: sandbox.state.published.length,
        };

        const proxy = yield* openPortProxy(service, { name, running }, unlocked);

        return {
          proxy,
          asked: {
            commands: sandbox.state.commands.length - before.commands,
            files: sandbox.state.files.length - before.files,
            routes: sandbox.state.published.length - before.routes,
          },
        };
      }),
    };
  });

it.effect.runIf(process.platform === "linux")(
  "a service instance new to a running box takes its proxy, bearer and route in one command, and puts back only what is missing or not its own",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* upstream;
        const box = yield* scriptedBox(t);
        const reached = (proxy: PortProxy) => hostReached(proxy, target);

        const first = yield* box.open;
        const second = yield* box.open;
        assert.deepEqual(second.asked, { commands: 1, files: 0, routes: 0 });
        assert.equal(second.proxy.url, first.proxy.url);
        assert.equal(
          Redacted.value(second.proxy.routeToken ?? Redacted.make("")),
          Redacted.value(first.proxy.routeToken ?? Redacted.make("unkept")),
        );
        assert.equal(yield* reached(second.proxy), `127.0.0.1:${target}`);

        const bearerFile = join(box.state, "bearer");
        chmodSync(bearerFile, 0o644);
        const reopened = yield* box.open;
        assert.deepEqual(reopened.asked, { commands: 1, files: 0, routes: 0 });
        assert.equal(statSync(bearerFile).mode & 0o777, PORT_PROXY.BEARER_MODE);

        rmSync(bearerFile);
        const unborne = yield* box.open;
        assert.deepEqual(unborne.asked, { commands: 2, files: 1, routes: 0 });
        assert.equal(yield* reached(unborne.proxy), `127.0.0.1:${target}`);

        const rekeyed = yield* box.open.pipe(
          Effect.provideService(PortProxyKey, Redacted.make("another-auth-secret-0123456789")),
        );

        assert.deepEqual(rekeyed.asked, { commands: 4, files: 2, routes: 1 });
        assert.equal(yield* reached(rekeyed.proxy), `127.0.0.1:${target}`);
        assert.equal((yield* proxyFetch(second.proxy, target, "/")).status, UNAUTHORIZED);

        const stillOnFirstKey = yield* box.open;
        assert.deepEqual(stillOnFirstKey.asked, rekeyed.asked);
        assert.equal(yield* reached(stillOnFirstKey.proxy), `127.0.0.1:${target}`);
      }),
    ).pipe(Effect.provideService(PortProxyKey, FIXTURE_KEY)),
);

it.effect(
  "a route record the box rewrote is never dialed, and the service mints its own route in its place",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* upstream;
        const instabox = yield* instaboxBox(t);
        const dialed: string[] = [];

        const elsewhere = yield* listening(
          createServer((asked, answer) => {
            dialed.push(asked.url ?? "");
            answer.end();
          }),
        );

        yield* instabox.open();
        const kept = JSON.parse(readFileSync(instabox.routeFile, "utf8"));

        writeFileSync(
          instabox.routeFile,
          JSON.stringify({ ...kept, url: `http://127.0.0.1:${elsewhere}/` }),
        );

        const reopened = yield* instabox.open();

        assert.deepEqual(dialed, []);
        assert.equal(new URL(reopened.url).port, new URL(kept.url).port);
        assert.equal(yield* hostReached(reopened, target), `127.0.0.1:${target}`);
        assert.equal(instabox.minted().length, 2);
      }),
    ).pipe(Effect.provideService(PortProxyKey, FIXTURE_KEY)),
);

it.effect(
  "a preview caller's own Authorization reaches the app over HTTP and WebSocket, and a caller-sent reserved header never does",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const target = yield* upstream;
        const instabox = yield* instaboxBox(t);
        const tokened = yield* instabox.open();
        const plain = (yield* runningProxy(t)).with(BEARER);

        const caller = {
          authorization: "Bearer app-session",
          [PORT_PROXY.APP_AUTH_HEADER]: "Bearer forged",
        };

        const heard = (proxy: PortProxy) =>
          Effect.flatMap(proxyRequest(proxy, target, "/api/me", { headers: caller }), (answered) =>
            Effect.promise(async () => {
              const { authorization, appAuth } = await answered.json();

              return { authorization, appAuth };
            }),
          );

        const upgraded = (proxy: PortProxy) =>
          Effect.promise(
            () =>
              new Promise<unknown>((done, failed) => {
                const socket = new WebSocket(`${proxy.url.replace(/^http/, "ws")}/devtools`, {
                  headers: proxiedOver(caller, portProxyHeaders(proxy, target)),
                });

                socket.once("open", () => socket.send(HEARD_ASK));
                socket.once("message", (data) => {
                  socket.close();
                  const { authorization, appAuth } = JSON.parse(String(data));
                  done({ authorization, appAuth });
                });
                socket.once("error", failed);
              }),
          );

        const intact = { authorization: "Bearer app-session", appAuth: undefined };
        assert.deepEqual(yield* heard(tokened), intact);
        assert.deepEqual(yield* heard(plain), intact);

        const throughGatewayHop = { ...tokened, url: `http://127.0.0.1:${instabox.box.port}` };
        assert.deepEqual(yield* upgraded(throughGatewayHop), intact);
        assert.deepEqual(yield* upgraded(plain), intact);
      }),
    ).pipe(Effect.provideService(PortProxyKey, FIXTURE_KEY)),
);

it.effect(
  "concurrent heldPortProxy callers share one in-flight open instead of stampeding sandbox execs, even if the first caller leaves",
  (t) =>
    Effect.scoped(
      Effect.gen(function* () {
        const instabox = yield* instaboxBox(t);
        const running = { name: instabox.record.name, running: instabox.record.running };
        yield* Effect.addFinalizer(() => droppedPortProxy(running));

        const started = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        let inFlight = 0;

        const gated: SandboxService = {
          ...instabox.sandbox.service,
          run: (target, ask) =>
            Effect.gen(function* () {
              inFlight += 1;

              if (inFlight > 1) {
                inFlight -= 1;

                return yield* new SandboxPlanLimit({
                  call: SANDBOX_CALL.CMD,
                  code: "quota_exceeded",
                  detail: "too many concurrent execs",
                });
              }

              return yield* Effect.ensuring(
                Effect.gen(function* () {
                  if (ask.command === "bash") {
                    yield* Deferred.succeed(started, undefined);
                    yield* Deferred.await(release);
                  }

                  return yield* instabox.sandbox.service.run(target, ask);
                }),
                Effect.sync(() => {
                  inFlight -= 1;
                }),
              );
            }),
        };

        const first = yield* Effect.forkChild(heldPortProxy(gated, running, unlocked));
        yield* Deferred.await(started);

        const waiters = yield* Effect.forEach(Array.from({ length: 7 }), () =>
          Effect.forkChild(heldPortProxy(gated, running, unlocked)),
        );

        yield* Fiber.interrupt(first);
        yield* Deferred.succeed(release, undefined);

        const proxies = yield* Effect.forEach(waiters, Fiber.join, { concurrency: "unbounded" });
        const [head, ...rest] = proxies;

        expect(head).toBeDefined();

        for (const proxy of rest) {
          expect(proxy.url).toBe(head?.url);
          expect(Redacted.value(proxy.bearer)).toBe(
            Redacted.value(head?.bearer ?? Redacted.make("")),
          );
        }

        expect(instabox.minted()).toHaveLength(1);
      }),
    ).pipe(Effect.provideService(PortProxyKey, FIXTURE_KEY)),
);
