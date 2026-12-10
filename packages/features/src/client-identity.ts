import { Effect, Layer, Option, Schema } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { PRODUCT_PLATFORM } from "./analytics/product-events.js";

export const HOSTED_API_VERSION = 21;

export const CLIENT_HEADER = {
  CLIENT: "vespin-client",
  API_VERSION: "vespin-api-version",
} as const;

export const CLIENT_PLATFORM = {
  DESKTOP: PRODUCT_PLATFORM.DESKTOP,
  WEB: PRODUCT_PLATFORM.WEB,
  IOS: PRODUCT_PLATFORM.IOS,
  CLI: "cli",
} as const;

type ClientPlatform = (typeof CLIENT_PLATFORM)[keyof typeof CLIENT_PLATFORM];

export interface ClientIdentity {
  readonly platform: ClientPlatform;
  readonly version: string;
}

const CLIENT_SEPARATOR = "/";

const VERSION_PATTERN = /^[0-9A-Za-z.+-]{1,64}$/u;

const UNVERSIONED_BUILD = "development";

export function clientHeaders(identity: ClientIdentity) {
  return {
    [CLIENT_HEADER.CLIENT]: `${identity.platform}${CLIENT_SEPARATOR}${identity.version || UNVERSIONED_BUILD}`,
    [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
  } satisfies Readonly<Record<string, string>>;
}

export function clientNamedOnService(
  http: HttpClient.HttpClient,
  identity: ClientIdentity,
  serviceBaseUrl: string,
): HttpClient.HttpClient {
  const origin = new URL(serviceBaseUrl).origin;
  const headers = clientHeaders(identity);

  return HttpClient.mapRequest(http, (request) =>
    request.url === origin || request.url.startsWith(`${origin}/`)
      ? HttpClientRequest.setHeaders(request, headers)
      : request,
  );
}

export function layerNamedOnService(
  identity: ClientIdentity,
  serviceBaseUrl: string,
  http: Layer.Layer<HttpClient.HttpClient> = FetchHttpClient.layer,
): Layer.Layer<HttpClient.HttpClient> {
  return Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      return clientNamedOnService(yield* HttpClient.HttpClient, identity, serviceBaseUrl);
    }),
  ).pipe(Layer.provide(http));
}

export interface PresentedClient extends ClientIdentity {
  readonly apiVersion: number;
}

const readPlatform = Schema.decodeUnknownOption(Schema.Literals(Object.values(CLIENT_PLATFORM)));

const readApiVersion = Schema.decodeUnknownOption(
  Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
);

export function presentedClient(headers: {
  readonly get: (name: string) => string | null;
}): PresentedClient | undefined {
  const named = headers.get(CLIENT_HEADER.CLIENT)?.trim() ?? "";
  const at = named.indexOf(CLIENT_SEPARATOR);

  if (at <= 0) return undefined;
  const platform = readPlatform(named.slice(0, at));
  const apiVersion = readApiVersion(headers.get(CLIENT_HEADER.API_VERSION)?.trim());
  const version = named.slice(at + 1);

  if (Option.isNone(platform) || Option.isNone(apiVersion) || !VERSION_PATTERN.test(version)) {
    return undefined;
  }

  return { platform: platform.value, version, apiVersion: apiVersion.value };
}
