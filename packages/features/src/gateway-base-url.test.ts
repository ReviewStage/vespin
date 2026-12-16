import { describe, expect, it } from "vitest";
import { GATEWAY_REACH, gatewayReach, gatewayThroughHost } from "./gateway-base-url.js";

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
