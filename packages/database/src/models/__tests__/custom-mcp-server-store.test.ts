import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  addCustomMcpServer,
  beginCustomMcpSignIn,
  keepCustomMcpTools,
  listConnectedCustomMcpServers,
  listCustomMcpServers,
  readConnectedCustomMcpServer,
  readCustomMcpServer,
  removeCustomMcpServer,
  renameCustomMcpServer,
  replaceCustomMcpServer,
} from "../custom-mcp-server-store.js";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const TOOLS = [{ name: "search" }];

function serverOf(name: string, at: number) {
  return {
    id: randomUUID(),
    name,
    url: `https://${name}.example.test/mcp`,
    auth: CUSTOM_MCP_AUTH.HEADER,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    sealed: { keyVersion: 1, sealedDataKey: "wrapped", sealedCredential: "sealed" },
    tools: TOOLS,
    at: new Date(at),
  };
}

it.layer(getTestDB())("a member's own MCP servers", (it) => {
  it.effect("each member lists and removes only their own, and a name is held once", () =>
    Effect.gen(function* () {
      const dean = yield* memberDb(yield* openAccount);
      const charles = yield* memberDb(yield* openAccount);

      assert.equal(yield* addCustomMcpServer(dean, serverOf("tracker", 2)), true);
      assert.equal(yield* addCustomMcpServer(dean, serverOf("docs", 1)), true);
      assert.equal(yield* addCustomMcpServer(dean, serverOf("tracker", 3)), false);
      assert.equal(yield* addCustomMcpServer(charles, serverOf("tracker", 4)), true);

      const listed = (yield* listCustomMcpServers(dean)).map(
        ({ id: _id, sealed: _sealed, ...server }) => server,
      );

      assert.deepEqual(listed, [
        {
          name: "docs",
          url: "https://docs.example.test/mcp",
          auth: CUSTOM_MCP_AUTH.HEADER,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          tools: TOOLS,
          createdAt: new Date(1),
        },
        {
          name: "tracker",
          url: "https://tracker.example.test/mcp",
          auth: CUSTOM_MCP_AUTH.HEADER,
          status: CUSTOM_MCP_STATUS.CONNECTED,
          tools: TOOLS,
          createdAt: new Date(2),
        },
      ]);

      assert.equal(yield* removeCustomMcpServer(charles, "docs"), false);
      assert.equal(yield* removeCustomMcpServer(dean, "docs"), true);
      assert.deepEqual(
        (yield* listCustomMcpServers(dean)).map((each) => each.name),
        ["tracker"],
      );
      assert.deepEqual(
        (yield* listCustomMcpServers(charles)).map((each) => each.name),
        ["tracker"],
      );
    }),
  );

  it.effect("each member renames and replaces only their own", () =>
    Effect.gen(function* () {
      const dean = yield* memberDb(yield* openAccount);
      const charles = yield* memberDb(yield* openAccount);
      const held = serverOf("tracker", 1);
      yield* addCustomMcpServer(dean, held);
      const before = yield* readCustomMcpServer(dean, "tracker");
      const at = new Date(2);

      expect(yield* renameCustomMcpServer(charles, held.id, { name: "taken", at })).toBe(false);
      expect(yield* replaceCustomMcpServer(charles, { ...held, at })).toBe(false);
      expect(yield* readCustomMcpServer(dean, "tracker")).toEqual(before);
      expect(yield* renameCustomMcpServer(dean, held.id, { name: "docs", at })).toBe(true);
      expect(yield* readCustomMcpServer(dean, "docs")).toEqual({ ...before, name: "docs" });
    }),
  );

  it.effect("each member's agents reach only that member's connected servers", () =>
    Effect.gen(function* () {
      const dean = yield* memberDb(yield* openAccount);
      const charles = yield* memberDb(yield* openAccount);
      yield* addCustomMcpServer(dean, serverOf("tracker", 1));
      yield* addCustomMcpServer(charles, serverOf("docs", 1));

      expect((yield* listConnectedCustomMcpServers(dean)).map((each) => each.name)).toEqual([
        "tracker",
      ]);
      expect(yield* readConnectedCustomMcpServer(charles, "tracker")).toBeUndefined();
    }),
  );

  it.effect("each member begins a sign-in only on their own server", () =>
    Effect.gen(function* () {
      const dean = yield* memberDb(yield* openAccount);
      const charles = yield* memberDb(yield* openAccount);

      const held = {
        ...serverOf("tracker", 1),
        auth: CUSTOM_MCP_AUTH.OAUTH,
        status: CUSTOM_MCP_STATUS.SIGN_IN,
      };

      yield* addCustomMcpServer(dean, held);
      const signIn = { state: randomUUID(), sealed: held.sealed, at: new Date(2) };

      expect(yield* beginCustomMcpSignIn(charles, held.id, signIn)).toBe(false);
      expect(yield* beginCustomMcpSignIn(dean, held.id, signIn)).toBe(true);
    }),
  );

  it.effect("tools listed at an address since replaced are not kept", () =>
    Effect.gen(function* () {
      const dean = yield* memberDb(yield* openAccount);
      const held = { ...serverOf("tracker", 1), sealed: undefined };
      yield* addCustomMcpServer(dean, held);
      const url = "https://moved.example.test/mcp";
      yield* replaceCustomMcpServer(dean, { ...held, url, at: new Date(2) });
      yield* keepCustomMcpTools(held, { tools: [], at: new Date(3) });

      expect(
        (yield* listCustomMcpServers(dean)).map((each) => ({ url: each.url, tools: each.tools })),
      ).toEqual([{ url, tools: TOOLS }]);
    }),
  );
});
