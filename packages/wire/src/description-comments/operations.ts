import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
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
  }),
] as const;
