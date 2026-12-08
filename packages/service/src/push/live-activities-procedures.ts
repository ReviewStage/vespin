import {
  endLiveActivityOnPhone,
  LIVE_ACTIVITY_TOKEN,
  type LiveActivityTokenKind,
  registerLiveActivityToken,
} from "@repo/database/models/live-activity-store";
import type { LiveActivityTokenRequest } from "@repo/features/live-activity-wire";
import type { PushDeviceDoneAnswer } from "@repo/features/push-device-wire";
import { Effect } from "effect";
import { afterResponse } from "../http/after-response.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "./live-activities.js";

export interface LiveActivitiesProcedureSeams {
  resolveUserId: UserIdResolver;
}

const DONE: PushDeviceDoneAnswer = { done: true };

const registered = Effect.fnUntraced(function* (
  userId: string,
  input: LiveActivityTokenRequest,
  kind: LiveActivityTokenKind,
) {
  const held = yield* hostedStoreOrUnavailable(
    registerLiveActivityToken(
      userId,
      { token: input.deviceToken.toLowerCase(), environment: input.environment },
      kind,
      input.token.toLowerCase(),
    ),
  );

  if (!held) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return DONE;
});

export function liveActivitiesProcedures(seams: LiveActivitiesProcedureSeams) {
  const signedIn = hosted.liveActivities.use(accountMiddleware(seams.resolveUserId));

  return {
    startToken: signedIn.startToken.effect(function* ({ input, context: { userId } }) {
      const done = yield* registered(userId, input, LIVE_ACTIVITY_TOKEN.START);
      yield* afterResponse(
        "a launched phone's widget push",
        refreshLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ROUTINE),
      );

      return done;
    }),

    activityToken: signedIn.activityToken.effect(function* ({ input, context: { userId } }) {
      return yield* registered(userId, input, LIVE_ACTIVITY_TOKEN.ACTIVITY);
    }),

    ended: signedIn.ended.effect(function* ({ input, context: { userId } }) {
      yield* hostedStoreOrUnavailable(
        endLiveActivityOnPhone(
          userId,
          { token: input.deviceToken.toLowerCase(), environment: input.environment },
          input.activityToken?.toLowerCase(),
        ),
      );

      return DONE;
    }),
  };
}
