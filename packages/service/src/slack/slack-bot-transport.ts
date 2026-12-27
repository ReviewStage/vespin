import { Effect, type Redacted, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { ConnectorService } from "../integrations/integration-connect.js";
import {
  SlackBotFailure,
  SlackFileFailure,
  type SlackFileTransfer,
  type SlackWebApi,
} from "./slack-bot-contract.js";
import {
  SLACK_CALL_AUTH,
  type SlackCallFailure,
  type SlackMethod,
  slackCall,
} from "./slack-web-api.js";

function tokenFor(
  method: SlackMethod,
  token: Redacted.Redacted<string> | undefined,
  members: ConnectorService,
  memberSubject: string | undefined,
): Effect.Effect<Redacted.Redacted<string>, SlackBotFailure> {
  if (memberSubject === undefined) {
    return token === undefined
      ? Effect.fail(new SlackBotFailure({ method }))
      : Effect.succeed(token);
  }

  return members.token(memberSubject, { fresh: false }).pipe(
    Effect.map((issued) => issued.token),
    Effect.mapError(() => new SlackBotFailure({ method })),
  );
}

function botFailureOf({ method, code }: SlackCallFailure): SlackBotFailure {
  return new SlackBotFailure(code === undefined ? { method } : { method, code });
}

export function slackWebApi(
  token: Redacted.Redacted<string> | undefined,
  members: ConnectorService,
  client: HttpClient.HttpClient,
): SlackWebApi {
  return (method, args, memberSubject) =>
    tokenFor(method, token, members, memberSubject).pipe(
      Effect.flatMap((bearer) =>
        slackCall(method, args, SLACK_CALL_AUTH.bearer(bearer)).pipe(Effect.mapError(botFailureOf)),
      ),
      Effect.provideService(HttpClient.HttpClient, client),
    );
}

const SLACK_FILE_HOST = "files.slack.com";

function isHttpsOn(url: string, host: string | undefined): boolean {
  const parsed = URL.parse(url);

  return (
    parsed !== null &&
    parsed.protocol === "https:" &&
    (host === undefined || parsed.hostname === host)
  );
}

export const sendSlackFile: SlackFileTransfer["send"] = (url, body) =>
  Effect.gen(function* () {
    if (!isHttpsOn(url, undefined)) return yield* Effect.fail(new SlackFileFailure());
    const fetch = yield* FetchHttpClient.Fetch;

    const init: RequestInit & { readonly duplex: "half" } = {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(body.byteCount),
      },
      body: body.stream,
      duplex: "half",
    };

    const answer = yield* Effect.tryPromise({
      try: (signal) => fetch(url, { ...init, signal }),
      catch: () => new SlackFileFailure(),
    });

    yield* Effect.promise(() => answer.body?.cancel().catch(() => undefined) ?? Promise.resolve());

    if (!answer.ok) return yield* Effect.fail(new SlackFileFailure());
  });

export function slackFileTransfer(
  token: Redacted.Redacted<string>,
  client: HttpClient.HttpClient,
): SlackFileTransfer {
  const failed = () => new SlackFileFailure();

  return {
    send: sendSlackFile,
    read: (url, maxBytes) =>
      Effect.gen(function* () {
        if (!isHttpsOn(url, SLACK_FILE_HOST)) return yield* Effect.fail(failed());
        const request = HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(token));

        const bytes = yield* Effect.gen(function* () {
          const response = yield* HttpClientResponse.filterStatusOk(yield* client.execute(request));

          if (Number(response.headers["content-length"] ?? 0) > maxBytes) {
            return yield* Effect.fail(failed());
          }

          return yield* response.arrayBuffer;
        }).pipe(Effect.scoped, Effect.mapError(failed));

        if (bytes.byteLength > maxBytes) return yield* Effect.fail(failed());

        return new Uint8Array(bytes);
      }),
    open: (url, maxBytes) =>
      Effect.gen(function* () {
        if (!isHttpsOn(url, SLACK_FILE_HOST)) return yield* Effect.fail(failed());
        const request = HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(token));

        const response = yield* client
          .execute(request)
          .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk), Effect.mapError(failed));

        const size = Number(response.headers["content-length"]);

        if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) {
          return yield* Effect.fail(failed());
        }

        return { stream: Stream.toReadableStream(response.stream), byteCount: size };
      }),
  };
}
