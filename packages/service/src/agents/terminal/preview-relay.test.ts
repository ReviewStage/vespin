import { type ChildProcess, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { temporaryDirectory } from "@repo/wire/testing";
import { afterEach, expect, it, type TestContext } from "vitest";
import {
  PREVIEW_ORIGIN_HEADER,
  PREVIEW_ORIGIN_VARIABLE,
  recordingRelay,
  relayPortOf,
  restoringRelay,
} from "./preview-relay.js";

const PREVIEW_ORIGIN = "https://acme-42-a1b2c3.vespin.page";

const SIBLING_ORIGIN = "https://acme-43-d4e5f6.vespin.page";

const LOW_PORTS = { FIRST: 28_300, SPAN: 4_400 } as const;

const READY_TRIES = 200;

const READY_PAUSE_MS = 25;

interface Started {
  server?: http.Server;
  relay?: ChildProcess;
  shell?: ChildProcess;
}

const started: Started = {};

afterEach(() => {
  if (started.shell?.pid !== undefined) process.kill(-started.shell.pid);
  started.relay?.kill();
  started.server?.close();
});

function listening(server: http.Server): Promise<number> {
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
      return { port, seen: await asked(relayPortOf(port), headers) };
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

it("keeps the preview's origin for the server it starts again", async (t) => {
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

  for (let tried = 1; ; tried++) {
    const up = await fetch(`http://127.0.0.1:${port}/`).then(
      () => true,
      () => false,
    );

    if (up) break;

    if (tried >= READY_TRIES) throw new Error("the server never came up");

    await delay(READY_PAUSE_MS);
  }

  const { args } = recordingRelay(port);
  started.relay = spawn(process.execPath, args.with(4, record), { stdio: "ignore" });

  for (let tried = 1; ; tried++) {
    const kept = await readFile(record, "utf8").catch(() => undefined);

    if (kept !== undefined) {
      expect(JSON.parse(kept).env).toMatchObject({ [PREVIEW_ORIGIN_VARIABLE]: PREVIEW_ORIGIN });

      return;
    }

    if (tried >= READY_TRIES) throw new Error("the relay recorded no server");

    await delay(READY_PAUSE_MS);
  }
});
