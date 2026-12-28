import { HOSTED_API_ERROR } from "@repo/wire";
import { Data, Duration, Effect, Option, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import {
  RUNNER_FAILURE,
  RUNNER_TOKEN_QUERY,
  type RunnerFailure,
  type RunnerTokenAnswer,
  RunnerTokenAnswerSchema,
} from "./protocol.js";
import { HTTP_OK, SERVICE_BACKOFF, START_READ_RETRIES, transientStatus } from "./service-retry.js";

const ASK_TIMEOUT = Duration.seconds(20);

const decodeAnswer = Schema.decodeUnknownOption(RunnerTokenAnswerSchema);

const decodeRefusal = Schema.decodeUnknownOption(
  Schema.Struct({ error: Schema.Literals(Object.values(HOSTED_API_ERROR)) }),
);

export class CodexTokenFailed extends Data.TaggedError("CodexTokenFailed")<{
  readonly failure: RunnerFailure;
  readonly detail: string;
  readonly transient: boolean;
}> {}

const unanswered = () =>
  new CodexTokenFailed({
    failure: RUNNER_FAILURE.CRASHED,
    transient: true,
    detail: "The service did not answer",
  });

const refusedBy = Effect.fnUntraced(function* (response: HttpClientResponse.HttpClientResponse) {
  const { status } = response;
  const body = yield* Effect.option(response.json);
  const code = Option.map(Option.flatMap(body, decodeRefusal), ({ error }) => error);
  const transient = transientStatus(status);

  return yield* new CodexTokenFailed({
    failure: transient ? RUNNER_FAILURE.CRASHED : RUNNER_FAILURE.REFUSED,
    transient,
    detail: `The service refused the plan's sign-in: ${Option.getOrElse(code, () => status)}`,
  });
});

export const askPlanTokens = Effect.fn("agent-runner/askPlanTokens")(function* (
  url: string,
  bearer: Redacted.Redacted,
  renew: boolean,
) {
  const client = yield* HttpClient.HttpClient;
  const asked = new URL(url);

  if (renew) asked.searchParams.set(RUNNER_TOKEN_QUERY.RENEW, "");

  const response = yield* client
    .execute(
      HttpClientRequest.post(asked.toString()).pipe(
        HttpClientRequest.bearerToken(Redacted.value(bearer)),
      ),
    )
    .pipe(
      Effect.mapError(unanswered),
      Effect.flatMap((answered) =>
        answered.status === HTTP_OK ? Effect.succeed(answered) : refusedBy(answered),
      ),
      Effect.retry({
        schedule: SERVICE_BACKOFF,
        times: START_READ_RETRIES,
        while: ({ transient }) => transient,
      }),
      Effect.timeoutOrElse({
        duration: ASK_TIMEOUT,
        orElse: () => Effect.fail(unanswered()),
      }),
    );

  const body = yield* response.json.pipe(
    Effect.mapError(
      () =>
        new CodexTokenFailed({
          failure: RUNNER_FAILURE.CRASHED,
          transient: false,
          detail: "The service's answer is not JSON",
        }),
    ),
  );

  const answer = decodeAnswer(body);

  if (Option.isNone(answer) || answer.value.accessToken === "") {
    return yield* new CodexTokenFailed({
      failure: RUNNER_FAILURE.CRASHED,
      transient: false,
      detail: "The service's answer holds no token",
    });
  }

  return answer.value satisfies RunnerTokenAnswer;
});
