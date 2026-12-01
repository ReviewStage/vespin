// service-call-watch.ts -- what watches each call the host makes to the service, above the live socket, so a device can note when a read went out and came back whichever way it went.

import { Context } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

/** Wraps a client the host calls the service through. */
export type WatchServiceCalls = (client: HttpClient.HttpClient) => HttpClient.HttpClient;

/**
 * Wraps the client every composer calls the service through, the live
 * socket's included (`live-socket.ts`), so what it watches sees a live read
 * the socket answered as well as one HTTP did; the client itself where the
 * device watches nothing.
 */
export const ServiceCallWatch = Context.Reference<WatchServiceCalls>(
  "@repo/host/ServiceCallWatch",
  {
    defaultValue: () => (client) => client,
  },
);
