import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect } from "effect";
import { expect, type TestContext } from "vitest";
import { WebSocket } from "ws";
import { DESKTOP_SERVER_SOURCE } from "./desktop-live-bridge.js";

const MARK = "desktop-bridge-test";

const DISPLAY = ":78";

const freePort = Effect.promise(
  () =>
    new Promise<number>((done, fail) => {
      const server = createNetServer();
      server.once("error", fail);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        const port = address !== null && typeof address !== "string" ? address.port : 0;
        server.close(() => done(port));
      });
    }),
);

const waitReady = (port: number) =>
  Effect.promise(async () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/`);
        if (response.headers.get("x-vespin-desktop-bridge") === MARK) return;
      } catch {}
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("desktop bridge server did not become ready");
  });

const runningBridge = (context: TestContext) =>
  Effect.gen(function* () {
    const folder = yield* Effect.promise(() => temporaryDirectory(context));
    const serverFile = join(folder, "server.cjs");
    const sessionFile = join(folder, "session.cjs");
    writeFileSync(serverFile, DESKTOP_SERVER_SOURCE);
    writeFileSync(
      sessionFile,
      'process.stdin.resume(); process.stdout.write("{\\"bridge\\":\\"ready\\"}\\n");\n',
    );
    const port = yield* freePort;
    const child: ChildProcess = yield* Effect.acquireRelease(
      Effect.sync(() =>
        spawn(process.execPath, ["--no-warnings", serverFile, String(port), sessionFile, MARK], {
          stdio: "ignore",
        }),
      ),
      (running) =>
        Effect.promise(
          () =>
            new Promise<void>((done) => {
              if (running.exitCode !== null || running.signalCode !== null) return done();
              running.once("exit", () => done());
              running.kill("SIGTERM");
            }),
        ),
    );
    yield* waitReady(port);
    return { port, child };
  });

const dial = (port: number, headers?: Record<string, string>) =>
  Effect.promise(
    () =>
      new Promise<{ readonly status: number; readonly opened: boolean }>((done, fail) => {
        const socket = new WebSocket(
          `ws://127.0.0.1:${port}/desktop?display=${encodeURIComponent(DISPLAY)}`,
          {
            headers,
          },
        );
        socket.once("open", () => {
          socket.close();
          done({ status: 101, opened: true });
        });
        socket.once("unexpected-response", (_request, response) => {
          done({ status: response.statusCode ?? 0, opened: false });
        });
        socket.once("error", fail);
      }),
  );

it.effect(
  "refuses WebSocket upgrades carrying an Origin header and allows non-browser upgrades",
  (context) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { port } = yield* runningBridge(context);

        const rejected = yield* dial(port, { Origin: "https://untrusted.example" });
        const accepted = yield* dial(port);

        expect(rejected).toEqual({ status: 403, opened: false });
        expect(accepted).toEqual({ status: 101, opened: true });
      }),
    ),
);
