import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { call, OPERATION_SCOPE } from "../operation/operation.js";
import { productEventsAnswerSchema } from "./events-wire.js";
import { EVENTS_PATH } from "./paths.js";

const EVENTS_MAXIMUM_BODY_BYTES = 16_384;

const ACCEPTED_STATUS = 202;

const SINCE = 36;

export const eventOperations = [
  call({
    name: "events.record",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: EVENTS_PATH,
    input: EffectSchema.Unknown,
    output: productEventsAnswerSchema,
    successStatus: ACCEPTED_STATUS,
    bodyCapBytes: EVENTS_MAXIMUM_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.QUOTA_EXHAUSTED, HOSTED_API_ERROR.UPSTREAM_ERROR],
  }),
] as const;
