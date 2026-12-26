import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { DESCRIPTION_COMMENT_BOUNDS } from "../tasks/description-comment-anchors.js";
import { TASK_PATH } from "../tasks/paths.js";
import { TASK_BOUNDS } from "../tasks/task-wire.js";
import { COMMENT_ACTION_BODY_BYTES } from "./body-bytes.js";
import {
  commentStartAnswerSchema,
  descriptionCommentActionRequestSchema,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentMediaIdSchema,
  descriptionCommentStartRequestSchema,
  descriptionCommentsAnswerSchema,
  descriptionCommentsCursorSchema,
  descriptionCommentThreadAnswerSchema,
} from "./description-comments-wire.js";

const START_BODY_BYTES =
  (TASK_BOUNDS.MAX_BODY_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS) *
    6 +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  1_024;

const COMMENTS_PATH = `${TASK_PATH}/comments` as const;

const taskIdField = { id: EffectSchema.String };

const threadParamsSchema = EffectSchema.Struct({ ...taskIdField, thread: EffectSchema.String });

const readQuerySchema = EffectSchema.Struct({
  ...taskIdField,
  page: EffectSchema.optionalKey(EffectSchema.String),
  media: EffectSchema.optionalKey(descriptionCommentMediaIdSchema),
  after: EffectSchema.optionalKey(descriptionCommentsCursorSchema),
});

const SINCE = 36;

export const descriptionCommentOperations = [
  query({
    name: "descriptionComments.read",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: COMMENTS_PATH,
    input: readQuerySchema,
    output: descriptionCommentsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "read_comments",
        description:
          "Read the comment threads on the description of the task taskId names, your own task or any other of your workspace, or on one of its pages or media attachments where you name page or media, or on a page or a picture or video alone where you name page or media without taskId: each thread's id, the words of the description it is on and their section, whether those words were since deleted, and every comment with who wrote it, when, and the names of the files it carries. A page's thread names the version it was left on and the element it is on, by its words and its path, or none for the whole page. A media thread names mediaId, normalized mediaRegion when pinned to a box or point, and mediaTimestampMs when left on a video timestamp. The open threads or the resolved ones, as status names. Reading asks nothing of you: reply only to a thread someone sent you.",
      },
      cli: {
        command: ["comment", "list"],
        description: "Print a task's comment threads, on its description or one of its pages",
        flagByInput: {
          id: CLI_INPUT.TASK,
          page: {
            name: "page",
            description: "One of the task's pages, by its id, to read its threads instead",
          },
        },
      },
    },
  }),
  query({
    name: "descriptionComments.mediaCounts",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${COMMENTS_PATH}/media-counts`,
    input: EffectSchema.Struct(taskIdField),
    output: descriptionCommentMediaCountsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "descriptionComments.start",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: COMMENTS_PATH,
    input: exactBodyInput(EffectSchema.Struct(taskIdField), descriptionCommentStartRequestSchema),
    output: commentStartAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: START_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ID_TAKEN],
    expose: {
      cli: {
        command: ["comment", "add"],
        description: "Start a comment thread on words of a task's description",
        flagByInput: {
          "params.id": CLI_INPUT.TASK,
          "body.quote": {
            name: "on",
            description:
              "The words of the description the thread stands on, copied exactly, as much as stands there once",
          },
          "body.words": { name: "file", description: "The comment, from a file or - for stdin" },
        },
      },
    },
  }),
  mutation({
    name: "descriptionComments.act",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${COMMENTS_PATH}/{thread}`,
    input: exactBodyInput(threadParamsSchema, descriptionCommentActionRequestSchema),
    output: descriptionCommentThreadAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: COMMENT_ACTION_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "reply_to_comment",
        description:
          "Reply in one comment thread, by the thread's id, as yourself: on the description, a page, or a picture of the task taskId names, or, leaving taskId out, on any thread you can open in your workspace, such as one on a picture in a Manager's chat; whoever can open what it is on sees it beside it. Reply where someone sent you the thread, answering what it asks; your replies send the thread to no one.",
      },
      cli: {
        command: ["comment", "reply"],
        description: "Reply in a comment thread; every agent in it is sent the reply",
        flagByInput: {
          "params.id": CLI_INPUT.TASK,
          "params.thread": {
            name: "thread",
            description: "The thread's id, as comment list prints it",
          },
          "body.words": { name: "file", description: "The comment, from a file or - for stdin" },
        },
      },
    },
  }),
] as const;
