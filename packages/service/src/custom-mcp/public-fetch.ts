import { type LookupAddress, lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Context, Effect } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";
import { Agent, fetch as undiciFetch } from "undici";

const MAX_REDIRECTS = 5;

const MAX_BODY_BYTES = 4 * 1024 * 1024;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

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

export class PublicAddressRefusal extends Error {
  override readonly name = "PublicAddressRefusal";
}

const FAMILY_OF_VERSION = new Map<number, "ipv4" | "ipv6">([
  [4, "ipv4"],
  [6, "ipv6"],
] as const);

function familyOf(address: string): "ipv4" | "ipv6" | undefined {
  return FAMILY_OF_VERSION.get(isIP(address));
}

function isPublicAddress(address: string): boolean {
  const family = familyOf(address);

  return family !== undefined && !BLOCKED.check(address, family);
}

function hostOf(url: URL): string {
  return url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
}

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

export function resolvesPublicly(url: string): Effect.Effect<boolean> {
  return Effect.callback<boolean>((resume) => {
    const read = new URL(url);

    if (writtenRefusal(read) !== undefined) return resume(Effect.succeed(false));

    if (familyOf(hostOf(read)) !== undefined) return resume(Effect.succeed(true));

    lookup(hostOf(read), { all: true }, (error, addresses) => {
      if (error !== null) return resume(Effect.succeed(true));

      resume(Effect.succeed(addresses.every((each) => isPublicAddress(each.address))));
    });
  });
}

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
    throw failure instanceof TypeError && failure.cause instanceof PublicAddressRefusal
      ? failure.cause
      : failure;
  }
}

export const publicFetch: typeof globalThis.fetch = async (input, init) => {
  const first = new URL(input instanceof Request ? input.url : input);
  const method = (init?.method ?? "GET").toUpperCase();
  let url = first;

  for (let hop = 0; ; hop += 1) {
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

export const MemberServerFetch = Context.Reference<typeof globalThis.fetch>(
  "custom-mcp/MemberServerFetch",
  { defaultValue: () => publicFetch },
);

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
