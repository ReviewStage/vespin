import { BlockList, connect, createServer, isIP, type Server, type Socket } from "node:net";
import { pipeline } from "node:stream";
import { GATEWAY_ENV } from "@repo/agent-runner/protocol";
import { Data, Effect, Semaphore } from "effect";
import type { SmolvmPortRange } from "../node/smolvm-client.js";

export const GATEWAY_RELAY_PORTS = {
  start: 29_470,
  end: 29_473,
} as const satisfies SmolvmPortRange;

export const HOST_VM_GUEST_HOST_NAME = "host.smolvm.internal";

const RELAY_ADDRESS = "127.0.0.1";

const HTTP_PROTOCOL = "http:";

const HTTP_PORT = 80;

const TAILNET_SUFFIX = ".ts.net";

const LOCAL_NAME = "localhost";

const RELAYED_URLS = [GATEWAY_ENV.ANTHROPIC_BASE_URL, GATEWAY_ENV.OPENAI_BASE_URL] as const;

const NON_PUBLIC_V4 = [
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["100.64.0.0", 10],
] as const;

const IP_FAMILY = { 4: "ipv4", 6: "ipv6" } as const;

const REFUSED = {
  ENCRYPTED:
    "a VM reaches a gateway on this machine's network only over plain http; give its URL as http",
  FULL: "every gateway relay port is bound to another gateway; restart the host to free them",
} as const;

export class GatewayRefused extends Data.TaggedError("GatewayRefused")<{
  readonly reason: string;
}> {}

export interface GatewayOrigin {
  readonly host: string;
  readonly port: number;
}

export interface GatewayRelay {
  readonly portOf: (origin: GatewayOrigin) => Effect.Effect<number, GatewayRefused>;
}

const nonPublic = new BlockList();

for (const [network, prefix] of NON_PUBLIC_V4) nonPublic.addSubnet(network, prefix, IP_FAMILY[4]);

nonPublic.addAddress("::1", IP_FAMILY[6]);

const bare = (hostname: string) => hostname.replace(/^\[(.*)\]$/u, "$1");

const isNonPublic = (host: string) => {
  const family = isIP(host);

  if (family === 4 || family === 6) return nonPublic.check(host, IP_FAMILY[family]);
  const name = host.toLowerCase().replace(/\.$/u, "");

  return name === LOCAL_NAME || name.endsWith(TAILNET_SUFFIX);
};

const afterAuthority = (raw: string) => {
  const authority = raw.indexOf("//") + 2;
  const end = raw.slice(authority).search(/[/?#]/u);

  return end === -1 ? "" : raw.slice(authority + end);
};

const relayedUrl = (relay: GatewayRelay, raw: string | undefined) => {
  if (raw === undefined || !URL.canParse(raw)) return Effect.succeed(raw);
  const url = new URL(raw);
  const host = bare(url.hostname);

  if (!isNonPublic(host)) return Effect.succeed(raw);

  if (url.protocol !== HTTP_PROTOCOL) {
    return Effect.fail(new GatewayRefused({ reason: REFUSED.ENCRYPTED }));
  }

  return Effect.map(
    relay.portOf({ host, port: url.port === "" ? HTTP_PORT : Number(url.port) }),
    (port) => `${HTTP_PROTOCOL}//${HOST_VM_GUEST_HOST_NAME}:${port}${afterAuthority(raw)}`,
  );
};

const spliced = (origin: GatewayOrigin) => (guest: Socket) => {
  const upstream = connect({ host: origin.host, port: origin.port, allowHalfOpen: true });
  const dropped = () => undefined;
  pipeline(guest, upstream, dropped);
  pipeline(upstream, guest, dropped);
};

const listening = (port: number, origin: GatewayOrigin) =>
  Effect.callback<Server | undefined>((resume) => {
    const server = createServer({ allowHalfOpen: true }, spliced(origin));
    const taken = () => resume(Effect.succeed(undefined));
    server.once("error", taken);
    server.listen({ host: RELAY_ADDRESS, port, exclusive: true }, () => {
      server.off("error", taken);
      server.on("error", () => undefined);
      resume(Effect.succeed(server));
    });
  });

export const gatewayEnvRelayed = (
  relay: GatewayRelay,
  env: Readonly<Record<string, string>>,
): Effect.Effect<Readonly<Record<string, string>>, GatewayRefused> =>
  Effect.map(
    Effect.forEach(RELAYED_URLS, (name) =>
      Effect.map(relayedUrl(relay, env[name]), (url) => (url === undefined ? [] : [[name, url]])),
    ),
    (urls) => ({ ...env, ...Object.fromEntries(urls.flat()) }),
  );

export const gatewayRelay = Effect.fnUntraced(function* () {
  const bound = new Map<number, { readonly origin: GatewayOrigin; readonly server: Server }>();
  const one = yield* Semaphore.make(1);

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const { server } of bound.values()) server.close();
      bound.clear();
    }),
  );

  const freshPort = Effect.fnUntraced(function* (origin: GatewayOrigin) {
    for (let port = GATEWAY_RELAY_PORTS.start; port <= GATEWAY_RELAY_PORTS.end; port += 1) {
      if (bound.has(port)) continue;
      const server = yield* listening(port, origin);

      if (server === undefined) continue;
      bound.set(port, { origin, server });

      return port;
    }

    return yield* new GatewayRefused({ reason: REFUSED.FULL });
  });

  const portOf = (origin: GatewayOrigin) =>
    Semaphore.withPermit(
      one,
      Effect.suspend(() => {
        for (const [port, held] of bound) {
          if (held.origin.host === origin.host && held.origin.port === origin.port) {
            return Effect.succeed(port);
          }
        }

        return freshPort(origin);
      }),
    );

  return { portOf } satisfies GatewayRelay;
});
