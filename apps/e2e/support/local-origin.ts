const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isLocalAddress(url: URL): boolean {
  return LOOPBACK_HOSTNAMES.has(url.hostname) || url.hostname.endsWith(".localhost");
}
