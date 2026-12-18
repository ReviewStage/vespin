import type { ManagerFace } from "@repo/features/manager-face";
import { Effect, type Redacted } from "effect";
import type { HttpClient } from "effect/http";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";
import {
  SLACK_CALL_AUTH,
  SLACK_CALL_DEADLINE,
  SLACK_CALL_OUTCOME,
  SLACK_METHOD,
  type SlackCallFailure,
  slackCall,
} from "./slack-web-api.js";

const ICON_UNANSWERED = "unanswered";

function errorOf({ outcome, code }: SlackCallFailure): string {
  return outcome === SLACK_CALL_OUTCOME.REFUSED ? (code ?? ICON_UNANSWERED) : ICON_UNANSWERED;
}

export function setManagerAppIcon(
  token: Redacted.Redacted<string>,
  appId: string,
  origin: string,
  face: ManagerFace,
): Effect.Effect<void, never, HttpClient.HttpClient> {
  return slackCall(
    SLACK_METHOD.APPS_ICON_SET,
    { app_id: appId, url: managerFacePictureUrl(origin, face) },
    SLACK_CALL_AUTH.bearer(token),
    SLACK_CALL_DEADLINE,
  ).pipe(
    Effect.asVoid,
    Effect.catch((failure) =>
      Effect.logWarning("A Manager's Slack app icon was not set", {
        appId,
        error: errorOf(failure),
      }),
    ),
  );
}
