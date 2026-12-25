import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import {
  repositoryPinRequestSchema,
  repositoryPinsAnswerSchema,
  repositoryPinsWrittenSchema,
} from "./repository-pins-wire.js";

const BODY_BYTES = 1_024;

export const REPOSITORY_PINS_PATH = "/api/repository-pins";

const SINCE = 36;

export const repositoryPinOperations = [
  query({
    name: "repositoryPins.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REPOSITORY_PINS_PATH,
    output: repositoryPinsAnswerSchema,
  }),
  mutation({
    name: "repositoryPins.set",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: REPOSITORY_PINS_PATH,
    input: exactInput(repositoryPinRequestSchema),
    output: repositoryPinsWrittenSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN],
  }),
] as const;
