import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { call, OPERATION_SCOPE } from "../operation/operation.js";
import {
  LINK_PREVIEW_QUERY,
  linkPreviewAnswerSchema,
  linkPreviewUrlSchema,
} from "./link-previews-wire.js";

const PREVIEW_BODY_BYTES = 4_096;

const SINCE = 36;

export const linkPreviewOperations = [
  call({
    name: "linkPreviews.read",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: "/api/link-previews",
    input: exactInput(
      EffectSchema.Struct({
        [LINK_PREVIEW_QUERY.URL]: linkPreviewUrlSchema,
        [LINK_PREVIEW_QUERY.WORKSPACE]: EffectSchema.optionalKey(EffectSchema.String),
      }),
    ),
    output: linkPreviewAnswerSchema,
    bodyCapBytes: PREVIEW_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.QUOTA_EXHAUSTED],
  }),
] as const;
