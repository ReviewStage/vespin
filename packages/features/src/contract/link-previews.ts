import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  LINK_PREVIEW_QUERY,
  linkPreviewAnswerSchema,
  linkPreviewUrlSchema,
} from "../link-preview-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const PREVIEW_BODY_BYTES = 4_096;

export const linkPreviewsContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(PREVIEW_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.LINK_PREVIEW }))
    .input(
      exactInput(
        EffectSchema.Struct({
          [LINK_PREVIEW_QUERY.URL]: linkPreviewUrlSchema,
          [LINK_PREVIEW_QUERY.WORKSPACE]: EffectSchema.optionalKey(EffectSchema.String),
        }),
      ),
    )
    .output(EffectSchema.flip(linkPreviewAnswerSchema)),
};
