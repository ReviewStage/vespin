import assert from "node:assert/strict";
import { Schema } from "effect";
import { describe, it } from "vitest";
import {
  CUSTOM_MCP_AUTH,
  customMcpAddRequestSchema,
  customMcpSetupProposalOf,
} from "./custom-mcp-wire.js";

const isAddRequest = Schema.is(customMcpAddRequestSchema);

function withHeader(headerName: string) {
  return {
    name: "tracker",
    url: "https://tracker.example.test/mcp",
    auth: CUSTOM_MCP_AUTH.HEADER,
    headerName,
    headerValue: "fixture-key",
  };
}

describe("a custom MCP server's credential header", () => {
  it.each(["Host", "X-Forwarded-Host", "mcp-session-id"])("refuses %s", (header) => {
    assert.equal(isAddRequest(withHeader(header)), false);
  });

  it("takes a header of the member's own", () => {
    assert.equal(isAddRequest(withHeader("X-API-Key")), true);
  });
});

describe("the server a setup card proposes", () => {
  const proposal = { name: "tracker", url: "https://tracker.example.test/mcp" };

  it("is read from the card", () => {
    assert.deepEqual(customMcpSetupProposalOf({ proposal }), proposal);
  });

  it.each([
    { card: "no proposal", proposal: undefined },
    { card: "another kind of proposal", proposal: { kind: "manager", request: {} } },
    { card: "an address that is not https", proposal: { ...proposal, url: "http://a.test" } },
  ])("is absent from a card with $card", ({ proposal: held }) => {
    assert.equal(customMcpSetupProposalOf({ proposal: held }), undefined);
  });
});
