/**
 * hosted-client.ts -- the hosted router's fetch as a test calls it, each request naming the client a current build names.
 *
 * The service refuses a procedure to a request that names no client
 * (`orpc/handler.ts`), as a build from before the headers, so a test that
 * stands in for a client sends what every client sends. A request that
 * names a client of its own keeps it.
 */

import {
  CLIENT_HEADER,
  CLIENT_PLATFORM,
  type ClientIdentity,
  clientHeaders,
} from "@repo/features/client-identity";
import { type HostedFetch, type HostedRouter, hostedFetch } from "../orpc/handler.js";

/** The build a test's request names where it names none. */
const TEST_CLIENT: ClientIdentity = { platform: CLIENT_PLATFORM.DESKTOP, version: "0.0.0-test" };

/** The request naming the test's client, unless it names one already. */
export function namedAsClient(request: Request): Request {
  if (request.headers.has(CLIENT_HEADER.CLIENT)) return request;
  const headers = new Headers(request.headers);

  for (const [name, value] of Object.entries(clientHeaders(TEST_CLIENT))) headers.set(name, value);

  return new Request(request, { headers });
}

/** The router's fetch, each request named as a current build names it (`namedAsClient`). */
export function hostedFetchAsClient(router: HostedRouter): HostedFetch {
  const answer = hostedFetch(router);

  return (request, services) => answer(namedAsClient(request), services);
}
