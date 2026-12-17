import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { AGENT_BOUNDS, MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agent-wire.js";
import {
  commentReadMarkAnswerSchema,
  commentReadMarkRequestSchema,
  commentVersionsAnswerSchema,
  DESCRIPTION_COMMENT_BOUNDS,
  descriptionCommentActionRequestSchema,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentMediaStartSchema,
  descriptionCommentThreadAnswerSchema,
  mediaCommentCountsRequestSchema,
  mediaCommentsAnswerSchema,
} from "../description-comment-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";

const START_BODY_BYTES =
  (DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS +
    DESCRIPTION_COMMENT_BOUNDS.MAX_MEDIA_ID_CHARS) *
    6 +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  1_024;

const ACTION_BODY_BYTES =
  DESCRIPTION_COMMENT_BOUNDS.MAX_WORDS_CHARS * 6 +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  AGENT_BOUNDS.MAX_ATTACHMENTS * 40 +
  1_024;

const COUNTS_BODY_BYTES =
  DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA *
    (DESCRIPTION_COMMENT_BOUNDS.MAX_MEDIA_ID_CHARS * 6 + 4) +
  1_024;

const READ_MARK_BODY_BYTES = 1_024;

const MEDIA_COMMENTS_PATH = "/api/media/{id}/comments";

const mediaIdField = { id: EffectSchema.String };

const START_STATUSES = [201, 200] as const;

const mediaCommentStartAnswerSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(START_STATUSES),
  body: descriptionCommentThreadAnswerSchema,
});

export const mediaCommentsContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: MEDIA_COMMENTS_PATH }))
    .input(EffectSchema.Struct(mediaIdField))
    .output(EffectSchema.flip(mediaCommentsAnswerSchema)),
  start: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.ID_TAKEN))
    .meta(bodyCap(START_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: MEDIA_COMMENTS_PATH,
        inputStructure: "detailed",
        outputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(mediaIdField), descriptionCommentMediaStartSchema))
    .output(EffectSchema.flip(mediaCommentStartAnswerSchema)),
  counts: declaredProcedure
    .meta(bodyCap(COUNTS_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MEDIA_COMMENT_COUNTS }))
    .input(exactInput(mediaCommentCountsRequestSchema))
    .output(EffectSchema.flip(descriptionCommentMediaCountsAnswerSchema)),
  act: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(ACTION_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: "/api/comments/{thread}",
        inputStructure: "detailed",
      }),
    )
    .input(
      exactBodyInput(
        EffectSchema.Struct({ thread: EffectSchema.String }),
        descriptionCommentActionRequestSchema,
      ),
    )
    .output(EffectSchema.flip(descriptionCommentThreadAnswerSchema)),
  versions: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(
      openapi({ method: HTTP_METHOD.GET, path: "/api/comments/{thread}/entries/{entry}/versions" }),
    )
    .input(EffectSchema.Struct({ thread: EffectSchema.String, entry: EffectSchema.String }))
    .output(EffectSchema.flip(commentVersionsAnswerSchema)),
  markRead: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(READ_MARK_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.PUT,
        path: "/api/comments/{thread}/read-mark",
        inputStructure: "detailed",
      }),
    )
    .input(
      exactBodyInput(
        EffectSchema.Struct({ thread: EffectSchema.String }),
        commentReadMarkRequestSchema,
      ),
    )
    .output(EffectSchema.flip(commentReadMarkAnswerSchema)),
};
