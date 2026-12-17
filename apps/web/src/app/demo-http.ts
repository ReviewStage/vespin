import { Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

const NOTHING_HOSTED = JSON.stringify(null);

function answeredInTab(): Promise<Response> {
  return Promise.resolve(
    new Response(NOTHING_HOSTED, { status: 200, headers: { "content-type": "application/json" } }),
  );
}

export const DEMO_HTTP_CLIENT = Layer.provide(
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.Fetch, answeredInTab),
);
