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
    expose: {
      cli: {
        command: ["repo", "pins"],
        description: "List the repositories you pinned in your sidebar, newest first",
        flagByInput: {},
      },
      memberTool: {
        name: "list_repository_pins",
        description:
          "List the repositories the member pinned in their sidebar, which groups their tasks by repository, newest pinned first: each as owner/name with when it was pinned, in milliseconds since the epoch. The pins are the member's own, in every workspace.",
      },
    },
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
    expose: {
      cli: {
        command: ["repo", "pin"],
        description: "Pin a repository in your sidebar",
        flagByInput: {
          repository: { name: "repository", description: "The repository, as owner/name" },
        },
      },
      memberTool: {
        name: "pin_repository",
        description:
          "Pin a repository in the member's sidebar, or unpin it, as their sidebar's Pin does: a pin names the repository alone and asks GitHub nothing, and pinning one already pinned, or unpinning one that is not, changes nothing. At most 50 stand at once.",
      },
    },
  }),
] as const;
