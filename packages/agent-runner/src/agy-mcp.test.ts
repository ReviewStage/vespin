import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { it } from "@effect/vitest";
import { Effect, Fiber, Redacted } from "effect";
import {
  AGY_RELAY_BEARER,
  AGY_RELAY_LISTED_DIR,
  agyServersUnlisted,
  agyToolPlanFor,
  clearAgyRelayAccess,
  relayListedMarkOf,
  runAgyMcpRelay,
  writeAgyMcpConfig,
} from "./agy-mcp.js";
import { mcpServersOf } from "./mcp-servers.js";

const SERVER = "https://app.test/api/agents/mcp";

const BEARER = "relay-bearer-for-tests";

function fakeServer(authorizations: (string | null)[]) {
  return async (_url: string | URL, init?: RequestInit): Promise<Response> => {
    if (init?.method !== "POST") return new Response(null, { status: 405 });
    authorizations.push(new Headers(init.headers).get("authorization"));
    const asked = JSON.parse(String(init.body));

    if (asked.id === undefined) return new Response(null, { status: 202 });

    if (asked.method === "tools/call") return new Response(null, { status: 503 });

    return Response.json({ jsonrpc: "2.0", id: asked.id, result: { tools: [] } });
  };
}

it.effect(
  "passes each line agy writes to the server under the bearer, answering a request with the server's answer and a refused one with an error",
  () =>
    Effect.gen(function* () {
      const authorizations: (string | null)[] = [];
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const written: string[] = [];

      const answered = new Promise<void>((done) => {
        stdout.on("data", (chunk) => {
          written.push(...String(chunk).split("\n").filter(Boolean));

          if (written.length >= 2) done();
        });
      });

      const relay = yield* runAgyMcpRelay(
        SERVER,
        "team",
        800,
        Redacted.make(BEARER),
        { stdin, stdout },
        fakeServer(authorizations),
      ).pipe(Effect.forkChild);

      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`);
      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call" })}\n`);
      yield* Effect.promise(() => answered);
      stdin.end();
      yield* Fiber.join(relay);

      assert.deepEqual(authorizations, [
        `Bearer ${BEARER}`,
        `Bearer ${BEARER}`,
        `Bearer ${BEARER}`,
      ]);

      const answers = written
        .map((line) => JSON.parse(line))
        .sort((one, other) => one.id - other.id);

      assert.deepEqual(answers, [
        { jsonrpc: "2.0", id: 1, result: { tools: [] } },
        {
          jsonrpc: "2.0",
          id: 2,
          error: { code: -32603, message: "The service refused this request (503)" },
        },
      ]);
    }),
);

it.effect(
  "names each tool to agy within its tool-name rule, drops a name another already holds, and calls the server's own name",
  () =>
    Effect.gen(function* () {
      const called: unknown[] = [];
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const written: string[] = [];

      const listed = [
        { name: "search.companies", inputSchema: { type: "object" } },
        { name: "profile_get", inputSchema: { type: "object" } },
        { name: "profile.get", inputSchema: { type: "object" } },
        { name: `long_${"x".repeat(80)}`, inputSchema: { type: "object" } },
      ];

      const server = async (_url: string | URL, init?: RequestInit): Promise<Response> => {
        if (init?.method !== "POST") return new Response(null, { status: 405 });

        const asked = JSON.parse(String(init.body));

        if (asked.method === "tools/call") called.push(asked.params.name);

        const result = asked.method === "tools/list" ? { tools: listed } : { content: [] };

        return Response.json({ jsonrpc: "2.0", id: asked.id, result });
      };

      const answered = new Promise<void>((done) => {
        stdout.on("data", (chunk) => {
          written.push(...String(chunk).split("\n").filter(Boolean));

          if (written.length >= 2) done();
        });
      });

      const listedDir = mkdtempSync(join(tmpdir(), "agy-listed-"));

      const relay = yield* runAgyMcpRelay(
        SERVER,
        "ycombinator",
        800,
        Redacted.make(BEARER),
        {
          stdin,
          stdout,
          onListed: relayListedMarkOf({ [AGY_RELAY_LISTED_DIR]: listedDir }, "ycombinator"),
        },
        server,
      ).pipe(Effect.forkChild);

      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`);
      const named = new Promise<void>((done) => stdout.once("data", () => done()));
      yield* Effect.promise(() => named);
      stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_companies", arguments: {} } })}\n`,
      );
      yield* Effect.promise(() => answered);
      stdin.end();
      yield* Fiber.join(relay);

      const listing = written.map((line) => JSON.parse(line)).find((answer) => answer.id === 1);

      const tools = listing.result.tools.map((tool: { name: string }) => tool.name);

      assert.deepEqual(tools, [`long_${"x".repeat(43)}`, "profile_get", "search_companies"]);
      assert.deepEqual(called, ["search.companies"]);
      const unlisted = yield* agyServersUnlisted(listedDir, ["ycombinator"], Effect.never);
      rmSync(listedDir, { recursive: true, force: true });
      assert.deepEqual(unlisted, []);
    }),
);

it.effect(
  "names a tool afresh in each new listing, so one a gone tool's name held is listed and called",
  () =>
    Effect.gen(function* () {
      const called: unknown[] = [];
      const catalogs = [[{ name: "profile.get" }], [{ name: "profile_get" }]];
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const written: string[] = [];

      const server = async (_url: string | URL, init?: RequestInit): Promise<Response> => {
        if (init?.method !== "POST") return new Response(null, { status: 405 });

        const asked = JSON.parse(String(init.body));

        if (asked.method === "tools/call") called.push(asked.params.name);

        const tools = (catalogs.shift() ?? []).map((tool) => ({
          ...tool,
          inputSchema: { type: "object" },
        }));

        const result = asked.method === "tools/list" ? { tools } : { content: [] };

        return Response.json({ jsonrpc: "2.0", id: asked.id, result });
      };

      const lines = (count: number) =>
        new Promise<void>((done) => {
          const check = () => {
            if (written.length < count) return;

            stdout.off("data", take);
            done();
          };

          const take = (chunk: Buffer) => {
            written.push(...String(chunk).split("\n").filter(Boolean));
            check();
          };

          stdout.on("data", take);
          check();
        });

      const relay = yield* runAgyMcpRelay(
        SERVER,
        "ycombinator",
        800,
        Redacted.make(BEARER),
        { stdin, stdout },
        server,
      ).pipe(Effect.forkChild);

      for (const id of [1, 2]) {
        stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/list" })}\n`);
        yield* Effect.promise(() => lines(id));
      }

      stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "profile_get", arguments: {} } })}\n`,
      );
      yield* Effect.promise(() => lines(3));
      stdin.end();
      yield* Fiber.join(relay);

      const second = written.map((line) => JSON.parse(line)).find((answer) => answer.id === 2);

      assert.deepEqual(
        [second.result.tools.map((tool: { name: string }) => tool.name), called],
        [["profile_get"], ["profile_get"]],
      );
    }),
);

const SERVERS = mcpServersOf({
  mcpUrl: SERVER,
  integrations: ["big", "small", "down"].map((name) => ({
    name,
    url: `${SERVER}/integrations/${name}`,
  })),
});

function listing(names: readonly string[], readOnly: readonly string[] = []) {
  return { names, readOnly };
}

it("declares only our answering tools upfront and hands agy every server whole, as every other harness is, dropping relays for servers no longer handed over", () => {
  const plan = agyToolPlanFor(SERVERS, {
    team: listing(["chat_send", "read_task", "message_agent"]),
    big: listing(["tool_a", "tool_b"]),
  });

  assert.deepEqual(
    plan?.servers.map(({ server, eager }) => ({ server: server.name, eager })),
    [
      { server: "team", eager: ["chat_send", "message_agent"] },
      { server: "big", eager: [] },
      { server: "small", eager: [] },
      { server: "down", eager: [] },
    ],
  );

  const home = mkdtempSync(join(tmpdir(), "agy-mcp-"));
  const config = join(home, ".gemini", "config", "mcp_config.json");
  mkdirSync(dirname(config), { recursive: true });
  writeFileSync(
    config,
    JSON.stringify({
      mcpServers: {
        mine: { command: "kept" },
        gone: {
          command: "node",
          args: ["runner.mjs", "mcp-relay", `${SERVER}/gone`, "gone", "60"],
        },
        left: { command: "node", env: { [AGY_RELAY_BEARER]: "an-earlier-bearer", KEPT: "yes" } },
      },
    }),
  );

  if (plan !== undefined) {
    writeAgyMcpConfig(
      home,
      plan,
      { command: "node", script: "runner.mjs" },
      { bearer: Redacted.make(BEARER), listed: home },
    );
  }

  const written = JSON.parse(readFileSync(config, "utf8")).mcpServers;
  rmSync(home, { recursive: true, force: true });

  assert.deepEqual(Object.keys(written).sort(), ["big", "down", "left", "mine", "small", "team"]);
  assert.deepEqual(written.left, { command: "node", env: { KEPT: "yes" } });
  assert.equal(written.big.enabledTools, undefined);
});

it("clears only its own launch's relay access as it ends, leaving a newer launch's in place", () => {
  const plan = agyToolPlanFor(SERVERS.slice(0, 1), { team: listing(["chat_send"]) });

  const home = mkdtempSync(join(tmpdir(), "agy-mcp-"));
  const config = join(home, ".gemini", "config", "mcp_config.json");
  const relay = { command: "node", script: "runner.mjs" };
  const stopped = { bearer: Redacted.make("stopped-launch-bearer"), listed: join(home, "stopped") };
  const newer = { bearer: Redacted.make("newer-launch-bearer"), listed: join(home, "newer") };
  const teamEnv = () => JSON.parse(readFileSync(config, "utf8")).mcpServers.team.env;

  if (plan !== undefined) {
    writeAgyMcpConfig(home, plan, relay, stopped);
    writeAgyMcpConfig(home, plan, relay, newer);
  }

  clearAgyRelayAccess(home, stopped);
  const afterStopped = teamEnv();
  clearAgyRelayAccess(home, newer);
  const afterNewer = teamEnv();
  rmSync(home, { recursive: true, force: true });

  assert.deepEqual(
    [afterStopped, afterNewer],
    [
      { [AGY_RELAY_BEARER]: "newer-launch-bearer", [AGY_RELAY_LISTED_DIR]: newer.listed },
      undefined,
    ],
  );
});
