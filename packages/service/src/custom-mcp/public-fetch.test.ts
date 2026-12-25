import dns, { type LookupAddress } from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import { it as effectIt } from "@effect/vitest";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicAddressRefusal, publicFetch, resolvesPublicly } from "./public-fetch.js";

describe("the fetch a member's own MCP server is reached on", () => {
  it.each([
    "http://93.184.215.14/mcp",
    "https://127.0.0.1/mcp",
    "https://169.254.169.254/latest/meta-data",
    "https://[::ffff:10.0.0.1]/mcp",
    "https://localhost/mcp",
  ])("refuses %s", async (url) => {
    await expect(publicFetch(url)).rejects.toBeInstanceOf(PublicAddressRefusal);
  });
});

describe("the addresses a member's own MCP server may stand at", () => {
  effectIt.effect.each([
    { range: "0.0.0.0/8", host: "0.1.2.3" },
    { range: "10.0.0.0/8", host: "10.255.0.1" },
    { range: "100.64.0.0/10", host: "100.127.255.1" },
    { range: "127.0.0.0/8", host: "127.8.8.8" },
    { range: "169.254.0.0/16", host: "169.254.169.254" },
    { range: "172.16.0.0/12", host: "172.31.255.1" },
    { range: "192.0.0.0/24", host: "192.0.0.8" },
    { range: "192.0.2.0/24", host: "192.0.2.1" },
    { range: "192.88.99.0/24", host: "192.88.99.1" },
    { range: "192.168.0.0/16", host: "192.168.255.1" },
    { range: "198.18.0.0/15", host: "198.19.255.1" },
    { range: "198.51.100.0/24", host: "198.51.100.1" },
    { range: "203.0.113.0/24", host: "203.0.113.1" },
    { range: "224.0.0.0/4", host: "239.255.255.250" },
    { range: "240.0.0.0/4", host: "250.0.0.1" },
    { range: "broadcast", host: "255.255.255.255" },
    { range: "::/128", host: "[::]" },
    { range: "::1/128", host: "[::1]" },
    { range: "64:ff9b::/96", host: "[64:ff9b::8.8.8.8]" },
    { range: "64:ff9b:1::/48", host: "[64:ff9b:1::1]" },
    { range: "100::/64", host: "[100::1]" },
    { range: "2001::/23", host: "[2001:1ff::1]" },
    { range: "2001:db8::/32", host: "[2001:db8::1]" },
    { range: "2002::/16", host: "[2002:808:808::1]" },
    { range: "fc00::/7", host: "[fd00:ec2::254]" },
    { range: "fe80::/10", host: "[fe80::1]" },
    { range: "ff00::/8", host: "[ff02::1]" },
    { range: "private IPv4 mapped into IPv6", host: "[::ffff:10.0.0.1]" },
    { range: "IPv4-compatible IPv6", host: "[::8.8.8.8]" },
    { range: "IPv6 outside 2000::/3", host: "[4000::1]" },
  ])("refuses $range at $host", ({ host }) =>
    Effect.gen(function* () {
      expect(yield* resolvesPublicly(`https://${host}/mcp`)).toBe(false);
    }),
  );

  effectIt.effect.each(["93.184.215.14", "[2606:4700:4700::1111]", "[::ffff:8.8.8.8]"])(
    "reaches %s",
    (host) =>
      Effect.gen(function* () {
        expect(yield* resolvesPublicly(`https://${host}/mcp`)).toBe(true);
      }),
  );
});

describe("the addresses a name resolves to", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  });

  effectIt.effect.each([
    { addresses: ["8.8.8.8", "2606:4700:4700::1111"], reached: true },
    { addresses: ["8.8.8.8", "10.0.0.1"], reached: false },
    { addresses: ["::8.8.8.8"], reached: false },
    { addresses: ["fe80::1%eth0"], reached: false },
  ])("$addresses is public: $reached", ({ addresses, reached }) =>
    Effect.gen(function* () {
      const answer = (
        _hostname: string,
        _options: dns.LookupAllOptions,
        callback: (error: NodeJS.ErrnoException | null, found: LookupAddress[]) => void,
      ) =>
        callback(
          null,
          addresses.map((address) => ({ address, family: 0 })),
        );

      // SAFETY: the guard only calls the overload that asks for all addresses, which `answer` implements.
      vi.spyOn(dns, "lookup").mockImplementation(answer as typeof dns.lookup);
      syncBuiltinESMExports();

      expect(yield* resolvesPublicly("https://mcp.example.com/")).toBe(reached);
    }),
  );
});
