import { describe, expect, it } from "vitest";
import { GATEWAY_REACH, gatewayReach } from "./gateway-base-url.js";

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
