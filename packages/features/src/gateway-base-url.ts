import { Option } from "effect";
import { GATEWAY_BASE_URL_MAX_CHARS } from "./provider-key-wire.js";

export const GATEWAY_REACH = {
  CLOUD: "cloud",
  HOST_ONLY: "host-only",
} as const;

export type GatewayReach = (typeof GATEWAY_REACH)[keyof typeof GATEWAY_REACH];

const HOST_ONLY_NAME = /^(?:[^.]+|\[.*\]|.+\.(?:ts\.net|local|localhost))$/u;

const NON_PUBLIC_V4: readonly (readonly [readonly [number, number, number, number], number])[] = [
  [[0, 0, 0, 0], 8],
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16],
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24],
  [[192, 0, 2, 0], 24],
  [[192, 88, 99, 0], 24],
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15],
  [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 4],
  [[240, 0, 0, 0], 4],
];

const THROUGH_HOST_V4: readonly (readonly [readonly [number, number, number, number], number])[] = [
  [[127, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
];

const THROUGH_HOST_NAME = /^(?:localhost|\[::1\]|\[fd7a:115c:a1e0:[0-9a-f:]*\]|.+\.ts\.net)$/u;

const DOTTED_QUAD = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u;

const v4Number = (octets: readonly number[]): number =>
  octets.reduce((sum, octet) => sum * 256 + octet, 0);

function inV4Blocks(
  hostname: string,
  blocks: readonly (readonly [readonly [number, number, number, number], number])[],
): boolean {
  const octets = DOTTED_QUAD.exec(hostname)?.slice(1).map(Number);

  if (octets === undefined) return false;
  const address = v4Number(octets);

  return blocks.some(([network, prefix]) => {
    const block = 2 ** (32 - prefix);

    return Math.floor(address / block) === Math.floor(v4Number(network) / block);
  });
}

const isNonPublicV4 = (hostname: string): boolean => inV4Blocks(hostname, NON_PUBLIC_V4);

const isHostOnly = (hostname: string): boolean =>
  HOST_ONLY_NAME.test(hostname) || isNonPublicV4(hostname);

export function gatewayBaseUrlOf(written: string): Option.Option<string> {
  const raw = written.trim();

  if (!URL.canParse(raw)) return Option.none();
  const url = new URL(raw);

  const admitted =
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.hostname !== "" &&
    url.username === "" &&
    url.password === "";

  return admitted
    ? Option.some(`${url.origin}${url.pathname.replace(/\/+$/u, "")}`)
    : Option.none();
}

export function gatewayReach(baseUrl: string): GatewayReach {
  const url = URL.canParse(baseUrl) ? new URL(baseUrl) : undefined;

  return url?.protocol === "https:" && !isHostOnly(url.hostname.replace(/\.$/u, ""))
    ? GATEWAY_REACH.CLOUD
    : GATEWAY_REACH.HOST_ONLY;
}

export function gatewayThroughHost(baseUrl: string): boolean {
  const url = URL.canParse(baseUrl) ? new URL(baseUrl) : undefined;
  const hostname = url?.hostname.toLowerCase().replace(/\.$/u, "") ?? "";

  return (
    url?.protocol === "http:" &&
    (THROUGH_HOST_NAME.test(hostname) || inV4Blocks(hostname, THROUGH_HOST_V4))
  );
}

export const GATEWAY_BASE_URL_STATE = {
  UNCHANGED: "unchanged",
  CLEARED: "cleared",
  SET: "set",
  INVALID: "invalid",
} as const;

export type GatewayBaseUrlWritten =
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.UNCHANGED }
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.CLEARED }
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.SET; readonly baseUrl: string }
  | { readonly state: typeof GATEWAY_BASE_URL_STATE.INVALID };

export function gatewayBaseUrlWritten(written: string, touched: boolean): GatewayBaseUrlWritten {
  if (!touched) return { state: GATEWAY_BASE_URL_STATE.UNCHANGED };

  if (written.trim() === "") return { state: GATEWAY_BASE_URL_STATE.CLEARED };
  const baseUrl = gatewayBaseUrlOf(written);

  return Option.isSome(baseUrl) && baseUrl.value.length <= GATEWAY_BASE_URL_MAX_CHARS
    ? { state: GATEWAY_BASE_URL_STATE.SET, baseUrl: baseUrl.value }
    : { state: GATEWAY_BASE_URL_STATE.INVALID };
}

export function sentBaseUrl(written: GatewayBaseUrlWritten): string | null | undefined {
  switch (written.state) {
    case GATEWAY_BASE_URL_STATE.UNCHANGED:
    case GATEWAY_BASE_URL_STATE.INVALID:
      return undefined;
    case GATEWAY_BASE_URL_STATE.CLEARED:
      return null;
    case GATEWAY_BASE_URL_STATE.SET:
      return written.baseUrl;
  }
}
