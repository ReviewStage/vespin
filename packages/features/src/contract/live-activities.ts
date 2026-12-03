import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  liveActivityEndedRequestSchema,
  liveActivityTokenRequestSchema,
} from "../live-activity-wire.js";
import { pushDeviceDoneAnswerSchema } from "../push-device-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const LIVE_ACTIVITY_BODY_BYTES = 2_048;

export const liveActivitiesContract = {
  startToken: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(LIVE_ACTIVITY_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_LIVE_ACTIVITIES_START_TOKEN,
      }),
    )
    .input(exactInput(liveActivityTokenRequestSchema))
    .output(EffectSchema.flip(pushDeviceDoneAnswerSchema)),
  activityToken: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(LIVE_ACTIVITY_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_LIVE_ACTIVITIES_ACTIVITY_TOKEN,
      }),
    )
    .input(exactInput(liveActivityTokenRequestSchema))
    .output(EffectSchema.flip(pushDeviceDoneAnswerSchema)),
  ended: declaredProcedure
    .meta(bodyCap(LIVE_ACTIVITY_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_LIVE_ACTIVITIES_ENDED,
      }),
    )
    .input(exactInput(liveActivityEndedRequestSchema))
    .output(EffectSchema.flip(pushDeviceDoneAnswerSchema)),
};
