import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { MAXIMUM_ATTACHMENTS_BODY_BYTES } from "../agent-wire.js";
import { composerDraftPlaceKeySchema } from "../composer-draft-clear.js";
import {
  COMPOSER_DRAFT_BOUNDS,
  COMPOSER_DRAFT_QUERY,
  composerDraftFileReadSchema,
  composerDraftListedSchema,
  composerDraftPutRequestSchema,
  composerDraftRemovedSchema,
  composerDraftUpdatedAtQuerySchema,
  composerDraftWrittenSchema,
} from "../composer-draft-wire.js";
import { INBOX_BOUNDS } from "../inbox-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR, wireUuidSchema } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const COMPOSER_DRAFT_BODY_BYTES =
  6 *
    (COMPOSER_DRAFT_BOUNDS.MAX_TEXT_CHARS +
      COMPOSER_DRAFT_BOUNDS.MAX_VALUES *
        (INBOX_BOUNDS.MAX_LABEL_CHARS + INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS)) +
  MAXIMUM_ATTACHMENTS_BODY_BYTES +
  4_096;

const composerDraftProcedure = declaredProcedure.errors(refuses(HOSTED_API_ERROR.NOT_FOUND));

export const composerDraftsContract = {
  list: composerDraftProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.COMPOSER_DRAFTS }))
    .input(
      EffectSchema.Struct({
        [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(workspaceIdSchema),
      }),
    )
    .output(EffectSchema.flip(composerDraftListedSchema)),
  put: composerDraftProcedure
    .errors(refuses(HOSTED_API_ERROR.UPLOAD_NOT_KEPT))
    .meta(bodyCap(COMPOSER_DRAFT_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.COMPOSER_DRAFTS }))
    .input(exactInput(composerDraftPutRequestSchema))
    .output(EffectSchema.flip(composerDraftWrittenSchema)),
  remove: composerDraftProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.DELETE,
        path: HOSTED_SERVICE_PATH.COMPOSER_DRAFTS,
        inputStructure: "detailed",
      }),
    )
    .input(
      EffectSchema.Struct({
        query: EffectSchema.Struct({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceIdSchema,
          [COMPOSER_DRAFT_QUERY.PLACE_KEY]: composerDraftPlaceKeySchema,
          [COMPOSER_DRAFT_QUERY.UPDATED_AT]: EffectSchema.optionalKey(
            composerDraftUpdatedAtQuerySchema,
          ),
        }),
      }),
    )
    .output(EffectSchema.flip(composerDraftRemovedSchema)),
  file: composerDraftProcedure
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: HOSTED_SERVICE_PATH.COMPOSER_DRAFT_FILE,
        inputStructure: "detailed",
      }),
    )
    .input(
      EffectSchema.Struct({
        query: EffectSchema.Struct({
          [COMPOSER_DRAFT_QUERY.WORKSPACE_ID]: workspaceIdSchema,
          [COMPOSER_DRAFT_QUERY.FILE_ID]: wireUuidSchema,
        }),
      }),
    )
    .output(EffectSchema.flip(composerDraftFileReadSchema)),
};
