import { type ChildProcess, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { temporaryDirectory } from "@repo/wire/testing";
import { afterEach, expect, it, type TestContext } from "vitest";
import {
  PREVIEW_ORIGIN_HEADER,
  PREVIEW_ORIGIN_VARIABLE,
  PREVIEW_RELAY_PORT,
  recordingRelay,
  restoringRelay,
} from "./preview-relay.js";
import { RUN_ACTION_PROCESS_NAME } from "./run-action-log.js";

const PREVIEW_ORIGIN = "https://acme-42-a1b2c3.vespin.page";

const SIBLING_ORIGIN = "https://acme-43-d4e5f6.vespin.page";

const LOW_PORTS = { FIRST: 28_300, SPAN: 4_400 } as const;

const READY_TRIES = 200;

const READY_PAUSE_MS = 25;

const RESTART_GRACE_MS = 1_000;

const HELD_PATH = "/events";

const SHORT_ANSWER = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok";

interface Started {
  server?: http.Server;
  netServer?: net.Server;
  relay?: ChildProcess;
  shell?: ChildProcess;
}

const started: Started = {};

afterEach(() => {
  if (started.shell?.pid !== undefined) process.kill(-started.shell.pid);
  started.relay?.kill();
  started.server?.close();
  started.netServer?.close();
});

function listening(server: http.Server | net.Server): Promise<number> {
  const port = LOW_PORTS.FIRST + Math.floor(Math.random() * LOW_PORTS.SPAN);

  return new Promise((resolve) => {
    server.once("error", () => resolve(listening(server)));
    server.listen(port, "127.0.0.1", () => resolve(port));
  });
}

function asked(port: number, headers: Record<string, string>): Promise<http.IncomingHttpHeaders> {
  return new Promise((resolve, reject) => {
    const request = http.get({ host: "127.0.0.1", port, path: "/settings", headers }, (answer) => {
      const chunks: Buffer[] = [];

      answer.on("data", (chunk: Buffer) => chunks.push(chunk));
      answer.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (error) {
          reject(error);
        }
      });
    });

    request.on("error", reject);
  });
}

async function relayedHeaders(
  t: TestContext,
  headers: Record<string, string>,
): Promise<{ port: number; seen: http.IncomingHttpHeaders }> {
  const server = http.createServer((request, answer) => {
    answer.end(JSON.stringify(request.headers));
  });

  started.server = server;

  const port = await listening(server);
  const record = join(await temporaryDirectory(t, "preview-relay-"), "preview.json");
  await writeFile(record, JSON.stringify({ port, argv: [] }));
  const { command, args } = restoringRelay();
  started.relay = spawn(
    command === "node" ? process.execPath : command,
    [...args.slice(0, -1), record],
    {
      stdio: "ignore",
    },
  );

  for (let tried = 1; ; tried++) {
    try {
      return { port, seen: await asked(PREVIEW_RELAY_PORT, headers) };
    } catch (error) {
      if (tried >= READY_TRIES) throw error;
      await delay(READY_PAUSE_MS);
    }
  }
}

it("presents a request from its own preview as one made to localhost", async (t) => {
  const { port, seen } = await relayedHeaders(t, {
    [PREVIEW_ORIGIN_HEADER]: PREVIEW_ORIGIN,
    origin: PREVIEW_ORIGIN,
    referer: `${PREVIEW_ORIGIN}/projects?tab=open`,
    "x-forwarded-host": "sb-route.vercel.run",
    "x-forwarded-proto": "https",
  });

  expect(seen).toMatchObject({
    host: `localhost:${port}`,
    origin: `http://localhost:${port}`,
    referer: `http://localhost:${port}/projects?tab=open`,
  });
  expect(seen).not.toHaveProperty("x-forwarded-host");
  expect(seen).not.toHaveProperty("x-forwarded-proto");
  expect(seen).not.toHaveProperty(PREVIEW_ORIGIN_HEADER);
});

it("leaves the Origin of another preview as it came", async (t) => {
  const { seen } = await relayedHeaders(t, {
    [PREVIEW_ORIGIN_HEADER]: PREVIEW_ORIGIN,
    origin: SIBLING_ORIGIN,
    referer: `${SIBLING_ORIGIN}/`,
  });

  expect(seen).toMatchObject({ origin: SIBLING_ORIGIN, referer: `${SIBLING_ORIGIN}/` });
});

function answers(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${port}/`).then(
    () => true,
    () => false,
  );
}

async function closed(port: number): Promise<void> {
  for (let tried = 1; await answers(port); tried++) {
    if (tried >= READY_TRIES) throw new Error(`${port} still answered`);

    await delay(READY_PAUSE_MS);
  }
}

async function answering(port: number): Promise<void> {
  for (let tried = 1; ; tried++) {
    if (await answers(port)) return;

    if (tried >= READY_TRIES) throw new Error(`nothing answered on ${port}`);

    await delay(READY_PAUSE_MS);
  }
}

it.runIf(process.platform === "linux")(
  "keeps the preview's origin for the server it starts again",
  async (t) => {
    const probe = http.createServer();
    const port = await listening(probe);
    await new Promise((resolve) => probe.close(resolve));
    const record = join(await temporaryDirectory(t, "preview-relay-"), "preview.json");
    const serve = `require("node:http").createServer((q, a) => a.end("up")).listen(${port}, "127.0.0.1")`;
    started.shell = spawn("sh", ["-c", `"${process.execPath}" -e '${serve}'; :`], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, [PREVIEW_ORIGIN_VARIABLE]: PREVIEW_ORIGIN },
    });
    await answering(port);

    const { args } = recordingRelay(port);
    started.relay = spawn(process.execPath, args.with(4, record), { stdio: "ignore" });
    await answering(PREVIEW_RELAY_PORT);

    expect(JSON.parse(await readFile(record, "utf8")).env).toMatchObject({
      [PREVIEW_ORIGIN_VARIABLE]: PREVIEW_ORIGIN,
    });
  },
);

it.runIf(process.platform === "linux")(
  "leaves a server a run action started for the run action to start again",
  async (t) => {
    const probe = http.createServer();
    const port = await listening(probe);
    await new Promise((resolve) => probe.close(resolve));
    const record = join(await temporaryDirectory(t, "preview-relay-"), "preview.json");
    const serve = `require("node:http").createServer((q, a) => a.end("up")).listen(${port}, "127.0.0.1")`;

    const shell = spawn(
      "sh",
      ["-c", `"${process.execPath}" -e '${serve}'; :`, RUN_ACTION_PROCESS_NAME],
      { detached: true, stdio: "ignore" },
    );

    started.shell = shell;
    await answering(port);

    const { args } = recordingRelay(port);
    const recording = spawn(process.execPath, args.with(4, record), { stdio: "ignore" });
    started.relay = recording;
    await answering(PREVIEW_RELAY_PORT);
    recording.kill();

    if (shell.pid !== undefined) process.kill(-shell.pid);

    delete started.shell;
    await Promise.all([closed(port), closed(PREVIEW_RELAY_PORT)]);

    const restoring = restoringRelay();

    started.relay = spawn(process.execPath, [...restoring.args.slice(0, -1), record], {
      stdio: "ignore",
    });
    await answering(PREVIEW_RELAY_PORT);
    await delay(RESTART_GRACE_MS);

    expect(await answers(port)).toBe(false);
  },
);

it("drops its request to the preview's server once the caller leaves before the answer", async (t) => {
  const reached = Promise.withResolvers<void>();
  const left = Promise.withResolvers<void>();

  const server = http.createServer((request, answer) => {
    if (request.url !== HELD_PATH) return void answer.end();
    request.socket.once("close", () => left.resolve());
    reached.resolve();
  });

  started.server = server;

  const port = await listening(server);
  const record = join(await temporaryDirectory(t, "preview-relay-"), "preview.json");
  await writeFile(record, JSON.stringify({ port, argv: [] }));
  const { args } = restoringRelay();
  started.relay = spawn(process.execPath, [...args.slice(0, -1), record], { stdio: "ignore" });
  await answering(PREVIEW_RELAY_PORT);

  const leaving = new AbortController();

  const asking = fetch(`http://127.0.0.1:${PREVIEW_RELAY_PORT}${HELD_PATH}`, {
    signal: leaving.signal,
  });

  await reached.promise;
  leaving.abort();
  await asking.catch(() => undefined);

  await left.promise;
});

it("drops its request to the preview's server once the caller leaves mid-upload", async (t) => {
  const left = Promise.withResolvers<void>();

  const server = net.createServer((socket) => {
    socket.once("data", (bytes) => {
      if (!String(bytes).startsWith(`POST ${HELD_PATH}`)) return void socket.end(SHORT_ANSWER);
      socket.once("close", () => left.resolve());
      socket.write(SHORT_ANSWER);
    });
  });

  started.netServer = server;

  const port = await listening(server);
  const record = join(await temporaryDirectory(t, "preview-relay-"), "preview.json");
  await writeFile(record, JSON.stringify({ port, argv: [] }));
  const { args } = restoringRelay();
  started.relay = spawn(process.execPath, [...args.slice(0, -1), record], { stdio: "ignore" });
  await answering(PREVIEW_RELAY_PORT);

  await new Promise<void>((answered) => {
    const uploading = http.request({
      host: "127.0.0.1",
      port: PREVIEW_RELAY_PORT,
      method: "POST",
      path: HELD_PATH,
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
  });

  await left.promise;
});
