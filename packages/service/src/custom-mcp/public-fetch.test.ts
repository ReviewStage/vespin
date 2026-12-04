import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { PublicAddressRefusal, publicFetch } from "./public-fetch.js";

describe("the fetch a member's own MCP server is reached on", () => {
  it.each([
    "http://93.184.215.14/mcp",
    "https://127.0.0.1/mcp",
    "https://169.254.169.254/latest/meta-data",
    "https://[::ffff:10.0.0.1]/mcp",
    "https://localhost/mcp",
  ])("refuses %s", async (url) => {
    await assert.rejects(publicFetch(url), PublicAddressRefusal);
  });
});
