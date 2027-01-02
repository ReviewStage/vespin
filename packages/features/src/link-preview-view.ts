import { linkPreviewAnswerSchema, linkPreviewUrlSchema } from "@repo/wire/link-previews";
import { Schema as EffectSchema } from "effect";
import { failureFactsSchema } from "./failure-facts.js";
import { HOSTED_CALL_FAILURE } from "./hosted-failure.js";

export const linkPreviewParamsSchema = EffectSchema.Struct({
  url: linkPreviewUrlSchema,
});

export const linkPreviewViewSchema = EffectSchema.Union([
  ...linkPreviewAnswerSchema.members,
  EffectSchema.Struct({
    failure: EffectSchema.Literal(HOSTED_CALL_FAILURE.UNANSWERED),
    cause: EffectSchema.optionalKey(failureFactsSchema),
  }),
]);

export type LinkPreviewView = typeof linkPreviewViewSchema.Type;

export const LINK_PREVIEW_UNANSWERED: LinkPreviewView = {
  failure: HOSTED_CALL_FAILURE.UNANSWERED,
};
