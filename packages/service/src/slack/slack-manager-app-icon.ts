import type { ManagerFace } from "@repo/features/manager-face";
import { Duration, Effect, Option, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";

const SLACK_ICON_SET_URL = "https://slack.com/api/apps.icon.set";

const ICON_SET_DEADLINE = Duration.seconds(10);

const ICON_UNANSWERED = "unanswered";

const IconAnswerSchema = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.optionalKey(Schema.String),
});

export function setManagerAppIcon(
  token: Redacted.Redacted<string>,
  appId: string,
  origin: string,
  face: ManagerFace,
): Effect.Effect<void, never, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(SLACK_ICON_SET_URL).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bearerToken(Redacted.value(token)),
    HttpClientRequest.bodyUrlParams({ app_id: appId, url: managerFacePictureUrl(origin, face) }),
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const said = yield* client
      .execute(request)
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(IconAnswerSchema)),
        Effect.scoped,
        Effect.timeout(ICON_SET_DEADLINE),
        Effect.option,
      );

    if (Option.isSome(said) && said.value.ok) return;

    const error = Option.match(said, {
      onNone: () => ICON_UNANSWERED,
      onSome: (answer) => answer.error ?? ICON_UNANSWERED,
    });

    yield* Effect.logWarning("A Manager's Slack app icon was not set", { appId, error });
  });
}
