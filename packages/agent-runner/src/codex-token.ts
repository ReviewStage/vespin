import { Data, Duration, Effect, Option, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { type RunnerTokenAnswer, RunnerTokenAnswerSchema } from "./protocol.js";
import { HTTP_OK, SERVICE_BACKOFF, START_READ_RETRIES, transientStatus } from "./service-retry.js";

const ASK_TIMEOUT = Duration.seconds(20);

const decodeAnswer = Schema.decodeUnknownOption(RunnerTokenAnswerSchema);

export class CodexTokenFailed extends Data.TaggedError("CodexTokenFailed")<{
  readonly detail: string;
  readonly transient: boolean;
}> {}

const unanswered = () =>
  new CodexTokenFailed({ transient: true, detail: "The service did not answer" });

export const askPlanTokens = Effect.fn("agent-runner/askPlanTokens")(function* (
  url: string,
  bearer: Redacted.Redacted,
) {
  const client = yield* HttpClient.HttpClient;

  const response = yield* client
    .execute(
      HttpClientRequest.post(url).pipe(HttpClientRequest.bearerToken(Redacted.value(bearer))),
    )
    .pipe(
      Effect.mapError(unanswered),
      Effect.filterOrFail(
        ({ status }) => status === HTTP_OK,
        ({ status }) =>
          new CodexTokenFailed({
            transient: transientStatus(status),
            detail: `The service refused the token: ${status}`,
          }),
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
      () => new CodexTokenFailed({ transient: false, detail: "The service's answer is not JSON" }),
    ),
  );

  const answer = decodeAnswer(body);

  if (Option.isNone(answer) || answer.value.accessToken === "") {
    return yield* new CodexTokenFailed({
      transient: false,
      detail: "The service's answer holds no token",
    });
  }

  return answer.value satisfies RunnerTokenAnswer;
});
