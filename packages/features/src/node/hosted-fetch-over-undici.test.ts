import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import diagnostics from "node:diagnostics_channel";
import { readFileSync } from "node:fs";
import {
  createSecureServer,
  type Http2SecureServer,
  type Http2Session,
  type ServerHttp2Session,
  type ServerHttp2Stream,
} from "node:http2";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { afterEach, test } from "vitest";
import {
  followConnections,
  hostedFetchOverUndici,
  spanWithConnection,
} from "./hosted-fetch-over-undici.js";

const HELD_READS = 12;

const HOLD_MS = 600;

const HALF_MS = 300;

const HALVES = "first half, second half";

interface Served {
  readonly origin: string;
  readonly sessions: ServerHttp2Session[];
  readonly silence: () => void;
  readonly heard: (count: number) => Promise<void>;
  readonly halfway: () => Promise<void>;
  readonly server: Http2SecureServer;
}

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function certificateFor(t: Parameters<typeof temporaryDirectory>[0]) {
  const directory = await temporaryDirectory(t);
  const [key, cert] = [join(directory, "key.pem"), join(directory, "cert.pem")];

  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
      ...["-keyout", key, "-out", cert, "-subj", "/CN=localhost"],
      ...["-addext", "subjectAltName=DNS:localhost"],
    ],
    { stdio: "ignore" },
  );

  return { key: readFileSync(key), cert: readFileSync(cert) };
}

async function serving(t: Parameters<typeof temporaryDirectory>[0]): Promise<Served> {
  const sessions: ServerHttp2Session[] = [];
  const silenced = new WeakSet<Http2Session>();
  const server = createSecureServer(await certificateFor(t));
  let streams = 0;

  server.on("session", (session) => sessions.push(session));

  server.on("stream", (stream: ServerHttp2Stream, headers) => {
    const path = String(headers[":path"]);
    streams += 1;
    server.emit("heard");
    const { session } = stream;

    if (session === undefined || silenced.has(session)) return;

    const answer = () => {
      if (stream.closed) return;
      stream.respond({ ":status": 200 });
      stream.end(path);
    };

    if (path === "/halves") {
      stream.respond({ ":status": 200, "content-length": HALVES.length });
      stream.write("first half, ", () => server.emit("halfway"));
      setTimeout(() => stream.end("second half"), HALF_MS);

      return;
    }

    if (path.startsWith("/hold")) setTimeout(answer, HOLD_MS);
    else answer();
  });

  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  // SAFETY: a server listening on a TCP port answers its address as one.
  const { port } = server.address() as AddressInfo;

  closers.push(
    () =>
      new Promise((closed) => {
        for (const session of sessions) session.destroy();
        server.close(() => closed());
      }),
  );

  return {
    origin: `https://localhost:${port}`,
    sessions,
    silence: () => {
      for (const session of sessions) silenced.add(session);
    },
    heard: (count) =>
      new Promise((enough) => {
        const check = () => {
          if (streams < count) return;
          server.off("heard", check);
          enough();
        };

        server.on("heard", check);
        check();
      }),
    halfway: () => new Promise((out) => server.once("halfway", () => out())),
    server,
  };
}

function fetching() {
  const hosted = hostedFetchOverUndici({ rejectUnauthorized: false });
  closers.unshift(() => hosted.close());

  return hosted;
}

async function asked(fetch: typeof globalThis.fetch, url: string, init?: RequestInit) {
  const startedAt = performance.now();

  try {
    const response = await fetch(url, init);

    return { body: await response.text(), ms: performance.now() - startedAt };
  } catch (error) {
    return { failed: String(error), ms: performance.now() - startedAt };
  }
}

function holding(fetch: typeof globalThis.fetch, origin: string) {
  return Promise.all(
    Array.from({ length: HELD_READS }, (_, index) => asked(fetch, `${origin}/hold-${index}`)),
  );
}

test("a burst of calls beside twelve held reads is answered at once, every call on one connection", async (t) => {
  const served = await serving(t);
  const { fetch } = fetching();

  const holds = holding(fetch, served.origin);

  const burst = await Promise.all(
    Array.from({ length: 20 }, (_, index) => asked(fetch, `${served.origin}/read-${index}`)),
  );

  assert.deepEqual(
    burst.map((call) => call.body),
    Array.from({ length: 20 }, (_, index) => `/read-${index}`),
  );
  assert.ok(Math.max(...burst.map((call) => call.ms)) < HOLD_MS, "no call waits on the holds");
  assert.equal((await holds).filter((call) => call.body !== undefined).length, HELD_READS);
  assert.equal(served.sessions.length, 1);
});

test("a GOAWAY under twelve held reads lets each finish on the drained connection, and a call after it goes out on a new one at once", async (t) => {
  const served = await serving(t);
  const { fetch } = fetching();

  const holds = holding(fetch, served.origin);
  await served.heard(HELD_READS);
  served.sessions[0]?.goaway(0, 2 ** 31 - 1);
  await new Promise((landed) => setTimeout(landed, 50));
  const after = await asked(fetch, `${served.origin}/after`);

  assert.equal(after.body, "/after");
  assert.ok(after.ms < HOLD_MS, "the call waits on none of the holds");
  assert.deepEqual(
    (await holds).map((call) => call.body),
    Array.from({ length: HELD_READS }, (_, index) => `/hold-${index}`),
  );
  assert.equal(served.sessions.length, 2);
});

test("a connection that stops answering costs no held read once the network comes back: each is asked again on a new one", async (t) => {
  const served = await serving(t);
  const { fetch, networkSaid } = fetching();

  await asked(fetch, `${served.origin}/read`);
  served.silence();
  const holds = holding(fetch, served.origin);
  await served.heard(1 + HELD_READS);
  networkSaid(false);
  networkSaid(true);

  const answered = await holds;

  assert.deepEqual(
    answered.map((call) => call.body),
    Array.from({ length: HELD_READS }, (_, index) => `/hold-${index}`),
  );
  assert.ok(
    Math.max(...answered.map((call) => call.ms)) < HOLD_MS * 3,
    "no read waits out a timeout",
  );
});

test("a write's answer under way as the service answers again, the network standing, finishes whole on its connection", async (t) => {
  const served = await serving(t);
  const { fetch, networkSaid } = fetching();

  const answering = asked(fetch, `${served.origin}/halves`, { method: "POST", body: "{}" });
  await served.halfway();
  networkSaid(true);

  assert.equal((await answering).body, HALVES);
  assert.equal(served.sessions.length, 1);
});

test("a call's span says the protocol of its connection and whether an earlier call opened it", async (t) => {
  const served = await serving(t);
  const { fetch } = fetching();
  const stop = followConnections();
  const told: Array<Record<string, string | boolean>> = [];

  const answered: diagnostics.ChannelListener = (message) => {
    const attributes: Record<string, string | boolean> = {};

    const span = {
      setAttribute: (key: string, value: string | boolean) => {
        attributes[key] = value;
      },
    };

    // SAFETY: undici names each answer's headers with the call they answer, which is all the hook reads.
    spanWithConnection(span, message as { request: object });
    told.push(attributes);
  };

  diagnostics.subscribe("undici:request:headers", answered);
  closers.push(async () => {
    diagnostics.unsubscribe("undici:request:headers", answered);
    stop();
  });

  await asked(fetch, `${served.origin}/first`);
  await asked(fetch, `${served.origin}/second`);

  assert.deepEqual(told, [
    { "network.protocol.version": "2", "http.connection.reused": false },
    { "network.protocol.version": "2", "http.connection.reused": true },
  ]);
});
