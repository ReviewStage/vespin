import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE } from "../operation/operation.js";
import { pushDeviceDoneAnswerSchema } from "../push-devices/push-devices-wire.js";
import {
  liveActivityEndedRequestSchema,
  liveActivityTokenRequestSchema,
} from "./live-activities-wire.js";
import { LIVE_ACTIVITY_PATH } from "./paths.js";

const LIVE_ACTIVITY_BODY_BYTES = 2_048;

const SINCE = 36;

export const liveActivityOperations = [
  mutation({
    name: "liveActivities.startToken",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: LIVE_ACTIVITY_PATH.START_TOKEN,
    input: exactInput(liveActivityTokenRequestSchema),
    output: pushDeviceDoneAnswerSchema,
    bodyCapBytes: LIVE_ACTIVITY_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "liveActivities.activityToken",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: LIVE_ACTIVITY_PATH.ACTIVITY_TOKEN,
    input: exactInput(liveActivityTokenRequestSchema),
    output: pushDeviceDoneAnswerSchema,
    bodyCapBytes: LIVE_ACTIVITY_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "liveActivities.ended",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: LIVE_ACTIVITY_PATH.ENDED,
    input: exactInput(liveActivityEndedRequestSchema),
    output: pushDeviceDoneAnswerSchema,
    bodyCapBytes: LIVE_ACTIVITY_BODY_BYTES,
  }),
] as const;
