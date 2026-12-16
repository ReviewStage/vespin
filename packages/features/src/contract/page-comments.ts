import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agent-wire.js";
import {
  DESCRIPTION_COMMENT_BOUNDS,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentPageStartSchema,
  descriptionCommentsAnswerSchema,
  descriptionCommentsCursorSchema,
  descriptionCommentThreadAnswerSchema,
  pageCommentCountsRequestSchema,
} from "../description-comment-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";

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

const START_STATUSES = [201, 200] as const;

const pageCommentStartAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(START_STATUSES),
  body: descriptionCommentThreadAnswerSchema,
});

export const pageCommentsContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: PAGE_COMMENTS_PATH }))
    .input(
      EffectSchema.Struct({
        ...pageIdField,
        after: EffectSchema.optionalKey(descriptionCommentsCursorSchema),
      }),
    )
    .output(EffectSchema.flip(descriptionCommentsAnswerSchema)),
  start: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ID_TAKEN))
    .meta(bodyCap(START_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: PAGE_COMMENTS_PATH,
        inputStructure: "detailed",
        outputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(pageIdField), descriptionCommentPageStartSchema))
    .output(EffectSchema.flip(pageCommentStartAnswerSchema)),
  counts: declaredProcedure
    .meta(bodyCap(COUNTS_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.PAGE_COMMENT_COUNTS }))
    .input(exactInput(pageCommentCountsRequestSchema))
    .output(EffectSchema.flip(descriptionCommentMediaCountsAnswerSchema)),
};
