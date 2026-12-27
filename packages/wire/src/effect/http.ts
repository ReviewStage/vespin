import { type Context, Effect, Stream } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";

const BODILESS_STATUS = {
  SWITCHING_PROTOCOLS: 101,
  NO_CONTENT: 204,
  RESET_CONTENT: 205,
  NOT_MODIFIED: 304,
} as const;

const bodilessStatuses: ReadonlySet<number> = new Set(Object.values(BODILESS_STATUS));

export function webResponseFromClientResponse(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<Response> {
  const init: ResponseInit = { status: response.status, headers: response.headers };

  if (bodilessStatuses.has(response.status)) return Effect.succeed(new Response(null, init));

  return Effect.map(
    Stream.toReadableStreamEffect(response.stream),
    (body) => new Response(body, init),
  );
}

export function fetchThrough(
  client: HttpClient.HttpClient,
  context: Context.Context<never>,
): typeof globalThis.fetch {
  return (input, init) => {
    const sent = new Request(input, init);

    const answered = Effect.gen(function* () {
      const text = yield* Effect.promise(() => sent.text());

      const bare = HttpClientRequest.fromWeb(
        new Request(sent.url, { method: sent.method, headers: sent.headers }),
      );

      const request =
        text === ""
          ? bare
          : HttpClientRequest.bodyText(bare, text, sent.headers.get("content-type") ?? undefined);

      const response = yield* client.execute(request);

      return new Response(
        bodilessStatuses.has(response.status)
          ? null
          : Stream.toReadableStreamWith(response.stream, context, { signal: sent.signal }),
        { status: response.status, headers: response.headers },
      );
    });

    return Effect.runPromiseWith(context)(answered, { signal: sent.signal });
  };
}
