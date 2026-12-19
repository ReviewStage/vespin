import { Data, Duration, Effect, Option, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { RUNNER_TOKEN_QUERY, type RunnerTokenAnswer, RunnerTokenAnswerSchema } from "./protocol.js";

const ASK_TIMEOUT = Duration.seconds(20);

const HTTP_OK = 200;

const decodeAnswer = Schema.decodeUnknownOption(RunnerTokenAnswerSchema);

export class CodexTokenFailed extends Data.TaggedError("CodexTokenFailed")<{
  readonly detail: string;
}> {}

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
      Effect.timeout(ASK_TIMEOUT),
      Effect.mapError(() => new CodexTokenFailed({ detail: "The service did not answer" })),
    );

  if (response.status !== HTTP_OK) {
    return yield* new CodexTokenFailed({
      detail: `The service refused the token: ${response.status}`,
    });
  }

  const body = yield* response.json.pipe(
    Effect.mapError(() => new CodexTokenFailed({ detail: "The service's answer is not JSON" })),
  );

  const answer = decodeAnswer(body);

  if (Option.isNone(answer) || answer.value.accessToken === "") {
    return yield* new CodexTokenFailed({ detail: "The service's answer holds no token" });
  }

  return answer.value satisfies RunnerTokenAnswer;
});
