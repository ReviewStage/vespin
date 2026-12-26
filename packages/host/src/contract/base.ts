import "@orpc/experimental-effect/extensions/input-output";
import { ORPCError } from "@orpc/client";
import { oc } from "@orpc/contract";
import { type FailureFacts, failureFactsSchema } from "@repo/features/failure-facts";
import { Schema as EffectSchema } from "effect";

export const ACT_ERROR = { REFUSED: "REFUSED" } as const;

const refusalData = EffectSchema.UndefinedOr(failureFactsSchema);

const isRefusalFacts = EffectSchema.is(failureFactsSchema);

export function actRefusalSentence(cause: unknown): string | undefined {
  return cause instanceof ORPCError && cause.code === ACT_ERROR.REFUSED ? cause.message : undefined;
}

export function actRefusalFacts(cause: unknown): FailureFacts | undefined {
  if (!(cause instanceof ORPCError) || cause.code !== ACT_ERROR.REFUSED) return undefined;

  return isRefusalFacts(cause.data) ? cause.data : undefined;
}

export function actProcedure(sentence: string) {
  return oc.errors({
    [ACT_ERROR.REFUSED]: { message: sentence, data: EffectSchema.toStandardSchemaV1(refusalData) },
  });
}

export function exactInput<Type, Encoded>(schema: EffectSchema.Codec<Type, Encoded>) {
  const copy = EffectSchema.make<EffectSchema.Codec<Type, Encoded>>(schema.ast);

  return EffectSchema.toStandardSchemaV1(copy, { parseOptions: { onExcessProperty: "error" } });
}

const PICTURE_MAX_CHARS = 64 * 1024 * 1024;

export const pictureBase64 = EffectSchema.String.check(
  EffectSchema.makeFilter((value) => value.length > 0),
  EffectSchema.isMaxLength(PICTURE_MAX_CHARS),
  EffectSchema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/u),
);
