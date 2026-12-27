import {
  CLIENT_HEADER,
  CLIENT_PLATFORM,
  type ClientIdentity,
  clientHeaders,
} from "@repo/features/client-identity";
import { Effect } from "effect";
import { type HostedFetch, type HostedRouter, hostedFetch } from "../orpc/handler.js";

const TEST_CLIENT: ClientIdentity = { platform: CLIENT_PLATFORM.DESKTOP, version: "0.0.0-test" };

export function namedAsClient(request: Request): Request {
  if (request.headers.has(CLIENT_HEADER.CLIENT)) return request;
  const headers = new Headers(request.headers);

  for (const [name, value] of Object.entries(clientHeaders(TEST_CLIENT))) headers.set(name, value);

  return new Request(request, { headers });
}

export function hostedFetchAsClient(router: HostedRouter): HostedFetch {
  const answer = hostedFetch(router, () => Effect.succeedNone);

  return (request, services) => answer(namedAsClient(request), services);
}
