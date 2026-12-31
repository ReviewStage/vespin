import { describe, expect, it } from "vitest";
import { type CustomMcpServer, draftedServerCard } from "./custom-mcp-form.js";
import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "./custom-mcp-wire.js";

const DRAFT = { name: "tracker", url: "https://tracker.test/mcp" };

function kept(status: CustomMcpServer["status"], url = DRAFT.url): CustomMcpServer {
  return { ...DRAFT, url, auth: CUSTOM_MCP_AUTH.NONE, status, tools: 0, createdAt: 0 };
}

describe("a drafted MCP server's card", () => {
  it.each([
    {
      name: "offers its set up while it is a draft",
      servers: [kept(CUSTOM_MCP_STATUS.DRAFT)],
      shows: { title: DRAFT.name, detail: DRAFT.url, act: "Set up", settled: false },
    },
    {
      name: "offers the sign-in it waits for",
      servers: [kept(CUSTOM_MCP_STATUS.SIGN_IN)],
      shows: { detail: `${DRAFT.url} · Waiting for you to sign in`, act: "Sign in" },
    },
    {
      name: "offers the sign-in that expired",
      servers: [kept(CUSTOM_MCP_STATUS.EXPIRED)],
      shows: { detail: `${DRAFT.url} · Sign-in expired`, act: "Sign in" },
    },
    {
      name: "says it is connected, with nothing left to press",
      servers: [kept(CUSTOM_MCP_STATUS.CONNECTED)],
      shows: { title: "tracker connected", act: undefined, settled: false },
    },
    {
      name: "settles once the draft is removed, or for a reader whose draft it is not",
      servers: [],
      shows: { title: DRAFT.name, act: undefined, settled: true },
    },
    {
      name: "never opens another server that took the draft's name",
      servers: [kept(CUSTOM_MCP_STATUS.DRAFT, "https://elsewhere.test/mcp")],
      shows: { detail: DRAFT.url, act: undefined, settled: true },
    },
  ])("$name", ({ servers, shows }) => {
    expect(draftedServerCard(DRAFT, { servers, failed: false })).toMatchObject(shows);
  });

  it("offers nothing until the servers are read, and the set up page's retry where they could not be", () => {
    expect(draftedServerCard(DRAFT, { servers: undefined, failed: false }).act).toBeUndefined();
    expect(draftedServerCard(DRAFT, { servers: undefined, failed: true }).act).toBe("Set up");
  });
});
