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
    expose: {
      cli: {
        command: ["section", "list"],
        description: "List your sidebar sections in the workspace, with the tasks in each",
        flagByInput: {},
      },
    },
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
    expose: {
      agentTool: {
        name: "create_section",
        description:
          "Make a section in your workspace's sidebar, for the developer you work for, to keep tasks in: it stands in their sidebar alone, as one they made from the sidebar would, with the title and the emoji given, and holds no task until update_task's sectionId moves one in. Make one when the developer asks for it, or to keep together the tasks you make for one piece of work that stands apart from yours; never otherwise on your own.",
      },
      cli: {
        command: ["section", "create"],
        description: "Make a section in your sidebar of the workspace, to keep tasks in",
        flagByInput: {
          title: { name: "title", description: "The section's title" },
        },
      },
      memberTool: {
        name: "create_section",
        description:
          "Make a section in the member's sidebar of a workspace they belong to, to keep tasks in: it stands in their sidebar alone, as one they made from the sidebar would, with the title and the emoji given, and holds no task until update_task's sectionId moves one in.",
      },
    },
  }),
] as const;
