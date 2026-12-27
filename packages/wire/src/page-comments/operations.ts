import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agents/agent-attachments.js";
import {
  commentStartAnswerSchema,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentPageStartSchema,
  descriptionCommentsAnswerSchema,
  descriptionCommentsCursorSchema,
  pageCommentCountsRequestSchema,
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
import { PAGE_COMMENT_COUNTS_PATH } from "./paths.js";

const START_BODY_BYTES =
  (DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_ELEMENT_PATH_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_SECTION_CHARS) *
    6 +
  DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION * 40 +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  1_024;

const COUNTS_BODY_BYTES = DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_PAGES * 40 + 1_024;

const PAGE_COMMENTS_PATH = "/api/pages/{id}/comments";

const pageIdField = { id: EffectSchema.String };

const readQuerySchema = EffectSchema.Struct({
  ...pageIdField,
  after: EffectSchema.optionalKey(descriptionCommentsCursorSchema),
});

const SINCE = 36;

export const pageCommentOperations = [
  query({
    name: "pageComments.read",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: PAGE_COMMENTS_PATH,
    input: readQuerySchema,
    output: descriptionCommentsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "pageComments.start",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: PAGE_COMMENTS_PATH,
    input: exactBodyInput(EffectSchema.Struct(pageIdField), descriptionCommentPageStartSchema),
    output: commentStartAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: START_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ID_TAKEN],
  }),
  call({
    name: "pageComments.counts",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: PAGE_COMMENT_COUNTS_PATH,
    input: exactInput(pageCommentCountsRequestSchema),
    output: descriptionCommentMediaCountsAnswerSchema,
    bodyCapBytes: COUNTS_BODY_BYTES,
  }),
] as const;
