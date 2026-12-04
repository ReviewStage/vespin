/**
 * public-fetch.ts -- the fetch every request to a member's own MCP server goes out on: https to a public address, and nothing else.
 *
 * A member names any address for their server, so the service must never be
 * the way to reach what only it can: its own network, the cloud's metadata
 * service, or a loopback port. Every connection resolves its host through a
 * lookup that refuses a private, loopback, link-local, shared, multicast, or
 * documentation address (`BLOCKED`, Node's own `net.BlockList`), so the
 * check stands on the very address the socket opens, and a name that
 * resolves one way when it is checked and another when it is reached
 * reaches nothing. A host written as an address is never looked up, so it
 * is checked as written, before the request goes out. A redirect is
 * followed by hand, a GET's alone, each hop checked again and one to
 * another origin sent without the request's headers; any other request's
 * redirect is answered as it came.
 *
 * Every answer's body is cut off past a bound as it is read
 * (`MAX_BODY_BYTES`), so a server cannot hold the service's memory.
 *
 * Note that it is undici's own fetch over undici 8, as the service's other
 * Node fetch is (`@repo/features/node/hosted-fetch-over-undici`), because
 * the lookup is a connection's option, which only a dispatcher of its own
 * takes.
 */

import { type LookupAddress, lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Context, Effect } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";
import { Agent, fetch as undiciFetch } from "undici";

const MAX_REDIRECTS = 5;

/** The most one answer's body may weigh, in bytes; a longer one fails as it is read. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** Every range no member's server may stand in, by IANA's special-purpose registries. */
const BLOCKED_V4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const BLOCKED_V6: readonly (readonly [string, number])[] = [
  ["::", 128],
  ["::1", 128],
  // Note that NAT64's and 6to4's addresses carry an IPv4 address that may be private; one mapped from IPv4 is checked against the IPv4 ranges by `BlockList` itself.
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
];

const BLOCKED = new BlockList();

for (const [network, prefix] of BLOCKED_V4) BLOCKED.addSubnet(network, prefix, "ipv4");

for (const [network, prefix] of BLOCKED_V6) BLOCKED.addSubnet(network, prefix, "ipv6");

/** Why a request went nowhere: its address is https to no public host. */
export class PublicAddressRefusal extends Error {
  override readonly name = "PublicAddressRefusal";
}

/** `BlockList`'s name for each IP version `isIP` answers; a name that is no address is neither. */
const FAMILY_OF_VERSION = new Map<number, "ipv4" | "ipv6">([
  [4, "ipv4"],
  [6, "ipv6"],
] as const);

function familyOf(address: string): "ipv4" | "ipv6" | undefined {
  return FAMILY_OF_VERSION.get(isIP(address));
}

/** Whether an address is one a member's server may stand at. */
function isPublicAddress(address: string): boolean {
  const family = familyOf(address);

  return family !== undefined && !BLOCKED.check(address, family);
}

function hostOf(url: URL): string {
  return url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
}

/** The refusal an address meets before anything is looked up or sent: not https, or a host written as an address no server may stand at. */
function writtenRefusal(url: URL): PublicAddressRefusal | undefined {
  if (url.protocol !== "https:") return new PublicAddressRefusal("only https is reached");
  const host = hostOf(url);

  return familyOf(host) !== undefined && !isPublicAddress(host)
    ? new PublicAddressRefusal("the address is not public")
    : undefined;
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error !== null) return callback(error, "", 0);

    if (addresses.length === 0 || !addresses.every((each) => isPublicAddress(each.address))) {
      return callback(
        new PublicAddressRefusal("the host resolves to an address that is not public"),
        "",
        0,
      );
    }

    if (options.all === true) return callback(null, addresses);
    const [first] = addresses;

    return callback(null, first?.address ?? "", first?.family ?? 0);
  });
};

const dispatcher = new Agent({ connect: { lookup: publicLookup } });

/**
 * Whether every address the URL's host resolves to is public, asked before a
 * request so a refusal can say why; the fetch checks again as it connects.
 */
export function resolvesPublicly(url: string): Effect.Effect<boolean> {
  return Effect.callback<boolean>((resume) => {
    const read = new URL(url);

    if (writtenRefusal(read) !== undefined) return resume(Effect.succeed(false));

    if (familyOf(hostOf(read)) !== undefined) return resume(Effect.succeed(true));

    lookup(hostOf(read), { all: true }, (error, addresses) => {
      // Note that a host that does not resolve is not refused here: the request fails as unreachable.
      if (error !== null) return resume(Effect.succeed(true));

      resume(Effect.succeed(addresses.every((each) => isPublicAddress(each.address))));
    });
  });
}

/** The answer with its body cut off, failing, past `MAX_BODY_BYTES`, so a server cannot hold the service's memory. */
function bounded(response: Response): Response {
  if (response.body === null) return response;
  let read = 0;

  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        read += chunk.byteLength;

        if (read > MAX_BODY_BYTES) {
          controller.error(new RangeError("the answer is longer than a member's server may send"));

          return;
        }

        controller.enqueue(chunk);
      },
    }),
  );

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function fetchHop(url: URL, init: RequestInit | undefined): Promise<Response> {
  const refusal = writtenRefusal(url);

  if (refusal !== undefined) throw refusal;

  // SAFETY: undici's fetch takes the WHATWG options Node's own does, which the DOM's types name apart only by their body and header types.
  const options = {
    ...(init as Parameters<typeof undiciFetch>[1]),
    redirect: "manual" as const,
    dispatcher,
  };

  try {
    const answered: object = await undiciFetch(url, options);

    // SAFETY: undici's fetch answers a WHATWG `Response`, which its own types name apart from the DOM's.
    return bounded(answered as Response);
  } catch (failure) {
    // Note that undici wraps the lookup's refusal as a failed fetch's cause; it is thrown as itself, so a caller reads why.
    throw failure instanceof TypeError && failure.cause instanceof PublicAddressRefusal
      ? failure.cause
      : failure;
  }
}

/** The fetch a request to a member's server goes out on. */
export const publicFetch: typeof globalThis.fetch = async (input, init) => {
  const first = new URL(input instanceof Request ? input.url : input);
  const method = (init?.method ?? "GET").toUpperCase();
  let url = first;

  for (let hop = 0; ; hop += 1) {
    // Note that a hop to another origin carries none of the request's headers, so a credential never leaves the server it was given for.
    const sent = url.origin === first.origin ? init : { ...init, headers: {} };
    const response = await fetchHop(url, sent);
    const location = response.headers.get("location");

    if (method !== "GET" || !REDIRECT_STATUSES.has(response.status) || location === null) {
      return response;
    }

    if (hop >= MAX_REDIRECTS) throw new PublicAddressRefusal("too many redirects");
    await response.body?.cancel();
    url = new URL(location, url);
  }
};

/**
 * The fetch a request to a member's server goes out on: the public fetch,
 * which a suite replaces with a fake standing for the member's server.
 */
export const MemberServerFetch = Context.Reference<typeof globalThis.fetch>(
  "custom-mcp/MemberServerFetch",
  { defaultValue: () => publicFetch },
);

/** The effect with every request it makes to a member's server, or its authorization server, on `MemberServerFetch`: its HTTP client's and the MCP SDK's alike. */
export function onPublicFetch<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, HttpClient.HttpClient>> {
  return Effect.gen(function* () {
    const fetch = yield* MemberServerFetch;

    return yield* effect.pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, fetch),
    );
  });
}
