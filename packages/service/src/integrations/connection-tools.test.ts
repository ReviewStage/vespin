import { toolCallView } from "@repo/features/tool-call-model";
import { CALL_KIND } from "@repo/features/turn-rows";
import { isRecord, type WireRecord } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { storedServerCall } from "./connection-tools.js";

function viewOf(server: string, tool: string, input: WireRecord) {
  const stored = storedServerCall(server, tool, input, "toolu_1");

  if (stored === undefined || !isRecord(stored.input)) throw new Error("not stored");

  return toolCallView({ tool: stored.name, input: stored.input, output: undefined });
}

describe("a call through the connections gateway", () => {
  it("draws as the connected app's own tool, like a direct call to it", () => {
    const direct = viewOf("vercel", "create_deployment", { project: "web" });

    const gateway = viewOf("connections", "call_tool", {
      server: "vercel",
      tool: "create_deployment",
      arguments: { project: "web" },
    });

    expect(gateway).toEqual(direct);
    expect(gateway).toMatchObject({
      kind: CALL_KIND.MCP_TOOL,
      subject: "create_deployment",
      server: "Vercel",
    });
  });

  it("draws a second account's tool under that account", () => {
    expect(
      viewOf("connections", "call_tool", {
        server: "github-2",
        tool: "list_issues",
        arguments: {},
      }),
    ).toEqual(viewOf("github-2", "list_issues", {}));
  });

  it("draws a member's own server's tool under that server's name", () => {
    expect(
      viewOf("connections", "call_tool", {
        server: "mobbin",
        tool: "search_screens",
        arguments: { query: "login" },
      }),
    ).toMatchObject({ kind: CALL_KIND.MCP_TOOL, subject: "search_screens", server: "mobbin" });
  });

  it("keeps a search's limit with the search it ran", () => {
    expect(
      storedServerCall("connections", "search_tools", { query: "deploy", limit: 2 }, "t"),
    ).toEqual({
      name: "connection_search",
      input: { query: "deploy", limit: 2 },
    });
  });

  it("draws a search as a tool search, on the connection it names", () => {
    expect(
      viewOf("connections", "search_tools", { query: "deploy", server: "vercel" }),
    ).toMatchObject({ kind: CALL_KIND.SEARCH_TOOLS, subject: "deploy", connection: "vercel" });
  });
});
