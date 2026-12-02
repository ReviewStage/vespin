import "@orpc/experimental-effect/extensions/input-output";
import { ORPCError } from "@orpc/client";
import { oc } from "@orpc/contract";
import { type FailureFacts, failureFactsSchema } from "@repo/features/failure-facts";
import { Schema as EffectSchema } from "effect";

/**
 * base.ts -- the builder every act procedure's contract starts from, and the refusal each declares.
 *
 * The import above is oRPC's Effect input-output extension, loaded here
 * because every act contract builds from this one, so `.input` and `.output`
 * take an Effect Schema before any procedure is declared. A refusal is one
 * declared error, `REFUSED`, whose message is the sentence the window that
 * asked draws; each procedure declares its own default sentence, which is
 * what it answers when nothing more particular is worth saying.
 */

/** The one error an act answers: refused, with a sentence. */
export const ACT_ERROR = { REFUSED: "REFUSED" } as const;

/** What a refusal carries as its data: the facts of the call that failed beneath it, where the host named them (`ActRefused`'s `cause`), or nothing. */
const refusalData = EffectSchema.UndefinedOr(failureFactsSchema);

const isRefusalFacts = EffectSchema.is(failureFactsSchema);

/**
 * The sentence an act's refusal carries, as the host drew it for the person
 * who asked; none for any other failure, such as a transport's or a fault's,
 * whose own text is for the log and never a screen. The panel's act door and
 * the iOS app's writes read a rejection through this one door.
 */
export function actRefusalSentence(cause: unknown): string | undefined {
  return cause instanceof ORPCError && cause.code === ACT_ERROR.REFUSED ? cause.message : undefined;
}

/**
 * What failed beneath an act's refusal, as the host named it: the facts it
 * carries as its data, which the window reports and never draws; none for a
 * refusal that carries none, or any other failure.
 */
export function actRefusalFacts(cause: unknown): FailureFacts | undefined {
  if (!(cause instanceof ORPCError) || cause.code !== ACT_ERROR.REFUSED) return undefined;

  return isRefusalFacts(cause.data) ? cause.data : undefined;
}

/** An act whose refusal, unless its row words one of its own, reads `sentence`, carrying what failed beneath it where the host names it. */
export function actProcedure(sentence: string) {
  return oc.errors({
    [ACT_ERROR.REFUSED]: { message: sentence, data: EffectSchema.toStandardSchemaV1(refusalData) },
  });
}

/**
 * A payload's schema as an act reads it: whole, a key the schema does not
 * name refused rather than dropped. The
 * extension above reads an Effect Schema with Effect's default parse
 * options, which drop such a key; a schema that already carries its
 * Standard Schema validation keeps it, so this one is converted first, on a
 * copy of its own, leaving the wire schema it was handed as it was.
 */
export function exactInput<Type, Encoded>(schema: EffectSchema.Codec<Type, Encoded>) {
  const copy = EffectSchema.make<EffectSchema.Codec<Type, Encoded>>(schema.ast);

  return EffectSchema.toStandardSchemaV1(copy, { parseOptions: { onExcessProperty: "error" } });
}
