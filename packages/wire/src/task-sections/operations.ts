import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import {
  taskSectionsAnswerSchema,
  taskSectionsWrittenSchema,
  taskSectionWriteSchema,
} from "./task-sections-wire.js";

const BODY_BYTES = 2_048;

export const TASK_SECTIONS_PATH = "/api/task-sections";

const SINCE = 36;

export const taskSectionOperations = [
  query({
    name: "taskSections.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TASK_SECTIONS_PATH,
    output: taskSectionsAnswerSchema,
  }),
  mutation({
    name: "taskSections.write",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: TASK_SECTIONS_PATH,
    input: exactInput(taskSectionWriteSchema),
    output: taskSectionsWrittenSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.ID_TAKEN],
  }),
] as const;
