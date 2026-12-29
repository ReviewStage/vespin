import { describe, expect, it } from "vitest";
import {
  GATEWAY_BASE_URL_STATE,
  GATEWAY_REACH,
  gatewayBaseUrlWritten,
  gatewayReach,
  gatewayThroughHost,
  sentBaseUrl,
} from "./gateway-base-url.js";
import { GATEWAY_BASE_URL_MAX_CHARS } from "./provider-key-wire.js";

describe("gatewayReach", () => {
  it.each([
    ["a public https host", "https://gateway.example.com/v1", GATEWAY_REACH.CLOUD],
    ["a public IPv4 literal", "https://8.8.8.8", GATEWAY_REACH.CLOUD],
    ["plain http", "http://gateway.example.com", GATEWAY_REACH.HOST_ONLY],
    ["loopback", "https://127.0.0.1:8317", GATEWAY_REACH.HOST_ONLY],
    ["localhost", "https://localhost:8317", GATEWAY_REACH.HOST_ONLY],
    ["RFC 1918", "https://172.20.4.1", GATEWAY_REACH.HOST_ONLY],
    ["link-local", "https://169.254.169.254", GATEWAY_REACH.HOST_ONLY],
    ["an IPv6 literal", "https://[fd12::1]", GATEWAY_REACH.HOST_ONLY],
    ["CGNAT", "https://100.100.1.2", GATEWAY_REACH.HOST_ONLY],
    ["a reserved IPv4 range", "https://198.18.0.1", GATEWAY_REACH.HOST_ONLY],
    ["a bare single-label name", "https://proxy:8317", GATEWAY_REACH.HOST_ONLY],
    ["a tailnet name", "https://proxy.tail1234.ts.net.", GATEWAY_REACH.HOST_ONLY],
  ])("%s is %s", (_, url, reach) => {
    expect(gatewayReach(url)).toBe(reach);
  });
});

describe("gatewayThroughHost", () => {
  it.each([
    ["loopback over http", "http://127.0.0.1:8317/v1", true],
    ["localhost over http", "http://localhost:8317", true],
    ["a tailnet address over http", "http://100.101.102.103:8317", true],
    ["a tailnet name over http", "http://proxy.tail1234.ts.net.:8317", true],
    ["a tailnet IPv6 address over http", "http://[fd7a:115c:a1e0::1]:8317", true],
    ["another unique local IPv6 address over http", "http://[fd00::1]:8317", false],
    ["loopback over https", "https://127.0.0.1:8317", false],
    ["RFC 1918 over http", "http://192.168.1.4:8317", false],
    ["a lookalike name", "http://proxy.ts.net.example.com", false],
  ])("%s is %s", (_, url, through) => {
    expect(gatewayThroughHost(url)).toBe(through);
  });
});

describe("gatewayBaseUrlWritten", () => {
  it.each([
    ["an untouched field", "https://gateway.example.com", false, undefined],
    ["an emptied field", "  ", true, null],
    ["an address", " https://gateway.example.com/v1/ ", true, "https://gateway.example.com/v1"],
  ])("sends %s", (_, written, touched, sent) => {
    expect(sentBaseUrl(gatewayBaseUrlWritten(written, touched))).toBe(sent);
  });

  it.each([
    ["no scheme", "gateway.example.com"],
    ["another scheme", "ftp://gateway.example.com"],
    ["a password", "https://dana:pass@gateway.example.com"],
    [
      "too long an address",
      `https://gateway.example.com/${"a".repeat(GATEWAY_BASE_URL_MAX_CHARS)}`,
    ],
  ])("refuses %s", (_, written) => {
    expect(gatewayBaseUrlWritten(written, true).state).toBe(GATEWAY_BASE_URL_STATE.INVALID);
  });
});
