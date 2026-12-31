import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  endLiveActivityOnPhone,
  LIVE_ACTIVITY_TOKEN,
  type LiveActivityTokenKind,
  registerLiveActivityToken,
} from "@repo/database/models/live-activity-store";
import { hostedOperations } from "@repo/features/contract";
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
import { handle } from "../orpc/handle.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "./live-activities.js";

export interface LiveActivitiesProcedureSeams {
  resolveUserId: UserIdResolver;
}

const DONE: PushDeviceDoneAnswer = { done: true };

const registered = Effect.fnUntraced(function* (
  db: MemberDatabase,
  input: LiveActivityTokenRequest,
  kind: LiveActivityTokenKind,
) {
  const held = yield* hostedStoreOrUnavailable(
    registerLiveActivityToken(
      db,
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

  return signedIn.router({
    startToken: handle(
      hostedOperations["liveActivities.startToken"],
      function* ({ input, db, userId }) {
        const done = yield* registered(db, input, LIVE_ACTIVITY_TOKEN.START);
        yield* afterResponse(
          "a launched phone's widget push",
          refreshLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ROUTINE),
        );

        return done;
      },
    ),

    activityToken: handle(
      hostedOperations["liveActivities.activityToken"],
      function* ({ input, db, userId }) {
        const done = yield* registered(db, input, LIVE_ACTIVITY_TOKEN.ACTIVITY);
        yield* afterResponse(
          "a registered live activity's refresh",
          refreshLiveActivity(userId, LIVE_ACTIVITY_CAUSE.ROUTINE),
        );

        return done;
      },
    ),

    ended: handle(hostedOperations["liveActivities.ended"], function* ({ input, db }) {
      yield* hostedStoreOrUnavailable(
        endLiveActivityOnPhone(
          db,
          { token: input.deviceToken.toLowerCase(), environment: input.environment },
          input.activityToken?.toLowerCase(),
        ),
      );

      return DONE;
    }),
  });
}
