import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createSecureServer } from "node:http2";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { temporaryDirectory } from "@repo/wire/testing";
import { type Cause, Duration, Effect, Queue, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { readLines } from "./lines.js";
import { RUNNER_LINES } from "./protocol.js";
import { serviceHttp } from "./service-http.js";

const LINE = "the next turn";

async function certificateIn(directory: string) {
  const [key, cert] = [join(directory, "key.pem"), join(directory, "cert.pem")];

  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
      ...["-keyout", key, "-out", cert, "-subj", "/CN=localhost"],
    ],
    { stdio: "ignore" },
  );

  return { key: readFileSync(key), cert: readFileSync(cert) };
}

it.effect("a poll the service never answers is asked again on a new connection", (t) =>
  Effect.gen(function* () {
    const directory = yield* Effect.promise(() => temporaryDirectory(t));
    const certificate = yield* Effect.promise(() => certificateIn(directory));
    const polledFrom = yield* Queue.unbounded<number | undefined>();
    let dead: number | undefined;

    const server = yield* Effect.acquireRelease(
      Effect.promise(async () => {
        const opened = createSecureServer({ ...certificate, allowHTTP1: true });

        opened.on("request", (request, response) => {
          const from = request.socket.remotePort;
          dead ??= from;
          Queue.offerUnsafe(polledFrom, from);

          if (from === dead) return;
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify({ lines: [{ seq: 1, text: LINE }] }));
        });

        await new Promise<void>((listening) => opened.listen(0, "127.0.0.1", listening));

        return opened;
      }),
      (opened) => Effect.sync(() => opened.close()),
    );

    // SAFETY: a server listening on a TCP port answers its address as one.
    const { port } = server.address() as AddressInfo;
    const lines = yield* Queue.unbounded<string, Cause.Done>();

    yield* readLines(
      { url: `https://localhost:${port}/lines`, bearer: Redacted.make("runner-bearer") },
      lines,
    ).pipe(Effect.provide(serviceHttp({ rejectUnauthorized: false })), Effect.forkScoped);

    const first = yield* Queue.take(polledFrom);
    yield* TestClock.adjust(Duration.millis(RUNNER_LINES.HOLD_MS + 15_000));
    yield* TestClock.adjust(Duration.seconds(1));

    expect(yield* Queue.take(polledFrom)).not.toBe(first);
    expect(yield* Queue.take(lines)).toBe(LINE);
  }),
);
