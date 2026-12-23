import { type ChildProcess, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect } from "effect";
import { expect, type TestContext } from "vitest";
import { WebSocket } from "ws";
import { DESKTOP_SERVER_SOURCE } from "./desktop-live-bridge.js";

const MARK = "desktop-bridge-test";

const DISPLAY = ":78";

const LAUNCHER_SOURCE = `"use strict";
const http = require("node:http");
const createServer = http.createServer;
http.createServer = (...args) => {
  const server = createServer.apply(http, args);
  server.once("listening", () => process.stdout.write(String(server.address().port) + "\\n"));
  return server;
};
require(process.env.BRIDGE_SERVER);
`;

const readBoundPort = (child: ChildProcess) =>
  Effect.promise(
    () =>
      new Promise<number>((done, fail) => {
        let output = "";
        const onData = (chunk: Buffer) => {
          output += chunk.toString("utf8");
          const newline = output.indexOf("\n");
          if (newline < 0) return;
          const port = Number(output.slice(0, newline));
          cleanup();
          if (Number.isInteger(port) && port > 0) done(port);
          else fail(new Error(`invalid port: ${output}`));
        };
        const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
          cleanup();
          fail(new Error(`desktop bridge exited early (code=${code}, signal=${signal})`));
        };
        const onError = (error: Error) => {
          cleanup();
          fail(error);
        };
        const cleanup = () => {
          child.stdout?.off("data", onData);
          child.off("exit", onExit);
          child.off("error", onError);
        };
        child.stdout?.on("data", onData);
        child.once("exit", onExit);
        child.once("error", onError);
      }),
  );

const runningBridge = (context: TestContext) =>
  Effect.gen(function* () {
    const folder = yield* Effect.promise(() => temporaryDirectory(context));
    const launcherFile = join(folder, "launcher.cjs");
    const serverFile = join(folder, "server.cjs");
    const sessionFile = join(folder, "session.cjs");
    writeFileSync(launcherFile, LAUNCHER_SOURCE);
    writeFileSync(serverFile, DESKTOP_SERVER_SOURCE);
    writeFileSync(
      sessionFile,
      'process.stdin.resume(); process.stdout.write("{\\"bridge\\":\\"ready\\"}\\n");\n',
    );
    const child: ChildProcess = yield* Effect.acquireRelease(
      Effect.sync(() =>
        spawn(process.execPath, ["--no-warnings", launcherFile, "0", sessionFile, MARK], {
          env: { ...process.env, BRIDGE_SERVER: serverFile },
          stdio: ["ignore", "pipe", "ignore"],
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
    const port = yield* readBoundPort(child);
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
