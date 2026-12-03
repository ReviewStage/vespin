import { Context } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

export type WatchServiceCalls = (client: HttpClient.HttpClient) => HttpClient.HttpClient;

export const ServiceCallWatch = Context.Reference<WatchServiceCalls>(
  "@repo/host/ServiceCallWatch",
  {
    defaultValue: () => (client) => client,
  },
);
