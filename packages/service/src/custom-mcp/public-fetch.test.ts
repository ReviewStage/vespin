import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { PublicAddressRefusal, publicFetch } from "./public-fetch.js";

/**
 * The fetch a member's server is reached on refuses, before any byte is
 * sent, an address that is not https, one written as a private or loopback
 * address, and a host that resolves to one (`localhost`, which the machine
 * answers itself, so no network is asked).
 */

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
