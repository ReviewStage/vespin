import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import { COMMENT_ACTION_BODY_BYTES } from "../description-comments/body-bytes.js";
import {
  commentReadMarkAnswerSchema,
  commentReadMarkRequestSchema,
  commentStartAnswerSchema,
  commentVersionsAnswerSchema,
  descriptionCommentActionRequestSchema,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentMediaStartSchema,
  descriptionCommentThreadAnswerSchema,
  mediaCommentCountsRequestSchema,
  mediaCommentsAnswerSchema,
} from "../description-comments/description-comments-wire.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
import { DESCRIPTION_COMMENT_BOUNDS } from "../tasks/description-comment-anchors.js";
import { MEDIA_COMMENT_COUNTS_PATH } from "./paths.js";

const START_BODY_BYTES =
  (DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_MEDIA_ID_CHARS) *
    6 +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  1_024;

const COUNTS_BODY_BYTES =
  DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA *
    (DESCRIPTION_COMMENT_BOUNDS.MAX_MEDIA_ID_CHARS * 6 + 4) +
  1_024;

const READ_MARK_BODY_BYTES = 1_024;

const MEDIA_COMMENTS_PATH = "/api/media/{id}/comments";

const COMMENT_THREAD_PATH = "/api/comments/{thread}";

const mediaIdSchema = EffectSchema.Struct({ id: EffectSchema.String });

const threadParamsSchema = EffectSchema.Struct({ thread: EffectSchema.String });

const entryParamsSchema = EffectSchema.Struct({
  thread: EffectSchema.String,
  entry: EffectSchema.String,
});

const SINCE = 36;

export const mediaCommentOperations = [
  query({
    name: "mediaComments.read",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MEDIA_COMMENTS_PATH,
    input: mediaIdSchema,
    output: mediaCommentsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "mediaComments.start",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MEDIA_COMMENTS_PATH,
    input: exactBodyInput(mediaIdSchema, descriptionCommentMediaStartSchema),
    output: commentStartAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: START_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ID_TAKEN],
  }),
  call({
    name: "mediaComments.counts",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MEDIA_COMMENT_COUNTS_PATH,
    input: exactInput(mediaCommentCountsRequestSchema),
    output: descriptionCommentMediaCountsAnswerSchema,
    bodyCapBytes: COUNTS_BODY_BYTES,
  }),
  mutation({
    name: "mediaComments.act",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: COMMENT_THREAD_PATH,
    input: exactBodyInput(threadParamsSchema, descriptionCommentActionRequestSchema),
    output: descriptionCommentThreadAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: COMMENT_ACTION_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "mediaComments.versions",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${COMMENT_THREAD_PATH}/entries/{entry}/versions`,
    input: entryParamsSchema,
    output: commentVersionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "mediaComments.markRead",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${COMMENT_THREAD_PATH}/read-mark`,
    input: exactBodyInput(threadParamsSchema, commentReadMarkRequestSchema),
    output: commentReadMarkAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: READ_MARK_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
