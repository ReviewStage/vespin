import { TOOL_GATEWAY } from "@repo/features/agent-tools";
import { describe, expect, it } from "vitest";
import { handedIntegrations } from "./native-agent-sessions.js";

const ORIGIN = "https://app.test";

describe("the servers a coding agent is handed for its connections", () => {
  it("is the one connections gateway, handed as an integration server, whatever apps are connected", () => {
    expect(handedIntegrations(["github", "github-2", "vercel", "mobbin"], ORIGIN)).toEqual([
      { name: TOOL_GATEWAY.SERVER, url: "https://app.test/api/agents/mcp/connections" },
    ]);
  });

  it("is nothing when no app is connected", () => {
    expect(handedIntegrations([], ORIGIN)).toEqual([]);
  });
});
