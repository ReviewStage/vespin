import { Option } from "effect";

export const GATEWAY_REACH = {
  CLOUD: "cloud",
  HOST_ONLY: "host-only",
} as const;

export type GatewayReach = (typeof GATEWAY_REACH)[keyof typeof GATEWAY_REACH];

const HOST_ONLY_HOST =
  /^(?:[^.]+|\[.*\]|(?:0|10|127)\.\d+\.\d+\.\d+|169\.254\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|.+\.(?:ts\.net|local|localhost))$/u;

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

  return url?.protocol === "https:" && !HOST_ONLY_HOST.test(url.hostname.replace(/\.$/u, ""))
    ? GATEWAY_REACH.CLOUD
    : GATEWAY_REACH.HOST_ONLY;
}
