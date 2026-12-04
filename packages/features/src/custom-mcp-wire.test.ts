import assert from "node:assert/strict";
import { Schema } from "effect";
import { describe, it } from "vitest";
import { CUSTOM_MCP_AUTH, customMcpAddRequestSchema } from "./custom-mcp-wire.js";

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
