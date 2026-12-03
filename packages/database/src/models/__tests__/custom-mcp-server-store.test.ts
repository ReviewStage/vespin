import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB } from "../../testing/index.js";
import {
  addCustomMcpServer,
  listCustomMcpServers,
  removeCustomMcpServer,
} from "../custom-mcp-server-store.js";

/**
 * A member's own MCP servers, over a real dialect: a member lists only their
 * own, never a credential, a second server of a name they keep saves
 * nothing, and no member removes another's.
 *
 * Synthetic accounts and servers throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const TOOLS = [{ name: "search" }];

function serverOf(userId: string, name: string, at: number) {
  return {
    id: randomUUID(),
    userId,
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
      const [dean, charles] = [yield* openAccount, yield* openAccount];

      assert.equal(yield* addCustomMcpServer(serverOf(dean, "tracker", 2)), true);
      assert.equal(yield* addCustomMcpServer(serverOf(dean, "docs", 1)), true);
      assert.equal(yield* addCustomMcpServer(serverOf(dean, "tracker", 3)), false);
      assert.equal(yield* addCustomMcpServer(serverOf(charles, "tracker", 4)), true);

      assert.deepEqual(yield* listCustomMcpServers(dean), [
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
});
