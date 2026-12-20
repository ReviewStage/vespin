import { TOOL_GATEWAY } from "@repo/features/agent-tools";
import { describe, expect, it } from "vitest";
import { handedIntegrations } from "./native-agent-sessions.js";

const ORIGIN = "https://app.test";

describe("the servers a coding agent is handed for its connections", () => {
  it("is the one connections gateway, handed as an integration server, whatever apps are connected", () => {
    expect(handedIntegrations(["vercel", "github-2", "github", "mobbin"], ORIGIN)).toEqual([
      {
        name: TOOL_GATEWAY.SERVER,
        url: "https://app.test/api/agents/mcp/connections?connections=github%2Cgithub-2%2Cmobbin%2Cvercel",
      },
    ]);
  });

  it("changes when the connected apps change, so a warm agent relaunches with the new ones", () => {
    expect(handedIntegrations(["github", "vercel"], ORIGIN)).not.toEqual(
      handedIntegrations(["github", "linear"], ORIGIN),
    );
  });

  it("is nothing when no app is connected", () => {
    expect(handedIntegrations([], ORIGIN)).toEqual([]);
  });
});
