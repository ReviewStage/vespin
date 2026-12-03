import "@orpc/experimental-effect/extensions/input-output";
import { defineMeta, oc } from "@orpc/contract";
import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR, type HostedApiError } from "../service-wire.js";
import { HOSTED_ERRORS } from "./errors.js";

export const ANY_PROCEDURE_REFUSALS = [
  HOSTED_API_ERROR.INVALID_TOKEN,
  HOSTED_API_ERROR.INVALID_REQUEST,
  HOSTED_API_ERROR.REQUEST_TOO_LARGE,
  HOSTED_API_ERROR.UNAVAILABLE,
] as const;

export function refuses<const Slugs extends readonly HostedApiError[]>(
  ...slugs: Slugs
): Pick<typeof HOSTED_ERRORS, Slugs[number]> {
  const declared: Partial<Record<HostedApiError, (typeof HOSTED_ERRORS)[HostedApiError]>> = {};

  for (const slug of slugs) declared[slug] = HOSTED_ERRORS[slug];

  // SAFETY: every slug named was copied from the map above, and only those.
  return declared as Pick<typeof HOSTED_ERRORS, Slugs[number]>;
}

export const declaredProcedure = oc.errors(refuses(...ANY_PROCEDURE_REFUSALS));

export const [bodyCap, getBodyCap] = defineMeta(
  "bodyCap",
  (incoming: number, _current: number | undefined) => incoming,
);

export function exactInput<Type, Encoded>(schema: EffectSchema.Codec<Type, Encoded>) {
  return EffectSchema.toStandardSchemaV1(
    EffectSchema.make<EffectSchema.Codec<Type, Encoded>>(schema.ast),
    {
      parseOptions: { onExcessProperty: "error" },
    },
  );
}

export function exactBodyInput<Params, ParamsEncoded, Body, BodyEncoded>(
  params: EffectSchema.Codec<Params, ParamsEncoded>,
  body: EffectSchema.Codec<Body, BodyEncoded>,
) {
  return exactInput(
    EffectSchema.Struct({
      params,
      query: EffectSchema.optionalKey(EffectSchema.Unknown),
      headers: EffectSchema.optionalKey(EffectSchema.Unknown),
      body,
    }),
  );
}
