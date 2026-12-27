import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { TASK_PATH } from "../tasks/paths.js";
import {
  DESCRIPTION_ATTACHMENT_STATUS,
  descriptionAttachmentAnswerSchema,
  descriptionAttachmentRequestSchema,
} from "./description-attachment-wire.js";
import { pageFrameAnswerSchema } from "./page-frame-answer.js";
import { taskPagesAnswerSchema, taskPageVersionAnswerSchema } from "./page-wire.js";
import { PICTURE_BOUNDS } from "./picture-wire.js";
import {
  taskFileAnswerSchema,
  taskSkillsAnswerSchema,
  taskSkillsQueryFields,
  taskTreeAnswerSchema,
} from "./task-files-wire.js";

const SINCE = 36;

const PICTURE_BODY_BYTES =
  Math.ceil(Math.max(PICTURE_BOUNDS.MAX_BYTES, PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES) / 3) * 4 +
  1_024;

export const TASK_FILE_QUERY_FLAG = "1";

const QUERY_FLAG = EffectSchema.Literal(TASK_FILE_QUERY_FLAG);

const taskInputSchema = EffectSchema.Struct({ id: EffectSchema.String });

export const taskFileQueryFields = {
  path: EffectSchema.optionalKey(EffectSchema.String),
  first: EffectSchema.optionalKey(EffectSchema.String),
  last: EffectSchema.optionalKey(EffectSchema.String),
  raw: EffectSchema.optionalKey(QUERY_FLAG),
  ref: EffectSchema.optionalKey(EffectSchema.String),
};

const taskFileQuerySchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  ...taskFileQueryFields,
});

const taskTreeQuerySchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  path: EffectSchema.optionalKey(EffectSchema.String),
  recursive: EffectSchema.optionalKey(QUERY_FLAG),
});

const taskPageVersionSchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  page: EffectSchema.String,
  version: EffectSchema.String,
});

const taskPageNewestSchema = EffectSchema.Struct({
  ...taskInputSchema.fields,
  page: EffectSchema.String,
});

const pictureKeptSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(DESCRIPTION_ATTACHMENT_STATUS)),
  body: descriptionAttachmentAnswerSchema,
});

export const taskFileOperations = [
  query({
    name: "taskFiles.file",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/file`,
    input: taskFileQuerySchema,
    output: taskFileAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["task", "cat"],
        description:
          "Print a file of a task's repository as GitHub holds it, at the default branch's head or a commit",
        flagByInput: {
          id: CLI_INPUT.TASK,
          path: { name: "path", description: "The file's path from the repository's root" },
          ref: {
            name: "commit",
            description:
              "Read at this commit, by its full SHA, rather than the default branch's head",
          },
        },
      },
    },
  }),
  query({
    name: "taskFiles.tree",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/tree`,
    input: taskTreeQuerySchema,
    output: taskTreeAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["task", "ls"],
        description:
          "List a folder of a task's repository as GitHub holds it at the default branch's head",
        flagByInput: {
          id: CLI_INPUT.TASK,
          path: {
            name: "path",
            description: "The folder's path from the repository's root; the root where left out",
          },
          recursive: {
            name: "recursive",
            description: "List everything under the folder, each by its path from it",
          },
        },
      },
    },
  }),
  query({
    name: "taskFiles.skills",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/skills`,
    input: EffectSchema.Struct({ ...taskInputSchema.fields, ...taskSkillsQueryFields }),
    output: taskSkillsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "taskFiles.keepPicture",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/attachments`,
    input: exactBodyInput(taskInputSchema, descriptionAttachmentRequestSchema),
    output: pictureKeptSchema,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: PICTURE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "taskFiles.pages",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/pages`,
    input: taskInputSchema,
    output: taskPagesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["page", "list"],
        description: "List the pages agents showed on a task",
        flagByInput: {
          id: {
            name: "task",
            description: "The task the page stands on, by its id, its number, or its key",
          },
        },
      },
    },
  }),
  query({
    name: "taskFiles.page",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/pages/{page}/versions/{version}`,
    input: taskPageVersionSchema,
    output: taskPageVersionAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "read_page",
        description:
          'Read a page an agent showed in your workspace, by its id and the version you name, its number or "newest": its title, the version read and the newest there is, its task, and its HTML, at most 40000 characters a read, cut after a line where one ends within them. Where nextOffset is not null, more is left: call again with the version read and offset: nextOffset for the rest. Read a page the developer pointed you at, or one another agent showed, before you build on it or revise it; revise a page of your own task by showing it again with show_page and its id.',
      },
      cli: {
        command: ["page", "show"],
        description: "Print one version of a page as its HTML",
        flagByInput: {
          id: {
            name: "task",
            description: "The task the page stands on, by its id, its number, or its key",
          },
          page: { name: "page", description: "The page's id, as page list prints it" },
          version: { name: "version", description: "The version to read" },
        },
      },
      memberTool: {
        name: "read_page",
        description:
          "Read a page an agent showed, by the page's id, in whichever of the member's workspaces it stands: its title, the version read (the one you name, by its number or \"newest\") and the newest there is, its task, or the agent it stands on where it was shown on none, and its HTML as it stands, at most 40000 characters a read, cut after a line where one ends within them, with how many were left out. Where nextOffset is not null, call again with the version read and offset: nextOffset for the rest.",
      },
    },
  }),
  query({
    name: "taskFiles.newestPage",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/pages/{page}`,
    input: taskPageNewestSchema,
    output: taskPageVersionAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "taskFiles.pageFrame",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${TASK_PATH}/pages/{page}/versions/{version}/frame`,
    input: taskPageVersionSchema,
    output: pageFrameAnswerSchema,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    navigable: true,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
