import { describe, expect, it } from "vitest";
import { mentionedServers } from "./mentioned-context.js";

describe("mentionedServers", () => {
  it("hands a member's own server mentioned by its link, and one of its tools, beside an integration's", () => {
    const words =
      "Check [@docs-search](mention://mcp/docs-search), its [@lookup](mention://mcp/team-wiki/lookup), and [@Notion](mention://mcp/notion).";

    expect(mentionedServers(words, null)).toEqual(["docs-search", "team-wiki", "notion"]);
  });
});
