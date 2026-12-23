import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { text } from "node:stream/consumers";
import { it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect } from "effect";
import { expect, type TestContext } from "vitest";
import { WebSocket } from "ws";
import {
  DESKTOP_BRIDGE_SOURCE,
  DESKTOP_LIVE,
  DESKTOP_SERVER_SOURCE,
} from "./desktop-live-bridge.js";

const MARK = "desktop-bridge-test";

const DISPLAY = ":78";

interface MouseInput {
  readonly type: "mousePressed" | "mouseMoved";
  readonly button?: "left";
  readonly x: number;
  readonly y: number;
}

const runningBridge = (context: TestContext) =>
  Effect.gen(function* () {
    const folder = yield* Effect.promise(() => temporaryDirectory(context));
    const serverFile = join(folder, "server.cjs");
    const sessionFile = join(folder, "session.cjs");
    writeFileSync(
      serverFile,
      `${DESKTOP_SERVER_SOURCE}\nserver.once("listening", () => process.stdout.end(String(server.address().port)));\n`,
    );
    writeFileSync(
      sessionFile,
      'process.stdin.resume(); process.stdout.write("{\\"bridge\\":\\"ready\\"}\\n");\n',
    );

    const child = yield* Effect.acquireRelease(
      Effect.sync(() =>
        spawn(process.execPath, ["--no-warnings", serverFile, "0", sessionFile, MARK], {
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

    const port = Number(yield* Effect.promise(() => text(child.stdout)));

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

it.effect("keeps taking input after a press and a release that never exit", (context) =>
  Effect.scoped(
    Effect.gen(function* () {
      const folder = yield* Effect.promise(() => temporaryDirectory(context));
      const sessionFile = join(folder, "session.cjs");
      const ranFile = join(folder, "ran");
      writeFileSync(sessionFile, DESKTOP_BRIDGE_SOURCE);
      writeFileSync(ranFile, "");
      writeFileSync(
        join(folder, "xdotool"),
        '#!/bin/sh\necho "$*" >>"$RAN_FILE"\ncase "$*" in *mousedown*|*mouseup*) exec sleep 600 ;; esac\n',
        { mode: 0o755 },
      );

      const session = yield* Effect.acquireRelease(
        Effect.sync(() =>
          spawn(
            process.execPath,
            [
              sessionFile,
              DISPLAY,
              "1280",
              "800",
              "8",
              "7",
              DESKTOP_LIVE.TARGET,
              "50",
              "20",
              "8",
              "500",
            ],
            {
              env: {
                ...process.env,
                PATH: [folder, process.env.PATH].join(delimiter),
                RAN_FILE: ranFile,
              },
              stdio: ["pipe", "ignore", "ignore"],
            },
          ),
        ),
        (running) => Effect.sync(() => running.kill("SIGKILL")),
      );

      const send = (method: string, params: MouseInput | Record<string, never>) =>
        session.stdin.write(`${JSON.stringify({ id: 1, method, params })}\n`);

      const ran = (lines: readonly string[]) =>
        Effect.promise(() =>
          expect
            .poll(() => readFileSync(ranFile, "utf8").split("\n").filter(Boolean), {
              timeout: 4000,
            })
            .toEqual(lines),
        );

      const press = "mousemove 1 1 mousedown 1";
      send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", x: 1, y: 1 });
      yield* ran([press]);

      send(DESKTOP_LIVE.LET_GO, {});
      send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
      yield* ran([press, "mouseup 1", "mousemove 5 5"]);

      send(DESKTOP_LIVE.LET_GO, {});
      yield* ran([press, "mouseup 1", "mousemove 5 5", "mouseup 1"]);
    }),
  ),
);
