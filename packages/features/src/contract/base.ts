import "@orpc/experimental-effect/extensions/input-output";
import {
  type AnySchema,
  defineMeta,
  type ErrorMap,
  type InferSchemaInput,
  type Meta,
  oc,
  type ProcedureContract,
  type ProcedureContractBuilderWithInputOutput,
} from "@orpc/contract";
import { getOpenAPIMeta } from "@orpc/openapi";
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

declare const NAVIGABLE: unique symbol;

export type Navigable<Procedure> = Procedure & { readonly [NAVIGABLE]: true };

const PATH_PARAMETER = /\{([^}]+)\}/gu;

const [navigableMeta, getNavigable] = defineMeta(
  "navigable",
  (incoming: true, _current: true | undefined) => incoming,
);

export function navigable<
  Input extends AnySchema,
  Output extends AnySchema,
  Errors extends ErrorMap,
>(
  procedure: ProcedureContractBuilderWithInputOutput<Input, Output, Errors>,
): Navigable<ProcedureContractBuilderWithInputOutput<Input, Output, Errors>> {
  // SAFETY: the brand is a type alone, standing for the navigable meta applied here.
  return procedure.meta(navigableMeta(true)) as Navigable<
    ProcedureContractBuilderWithInputOutput<Input, Output, Errors>
  >;
}

export function isNavigable(procedure: { readonly "~orpc": { readonly meta: Meta } }): boolean {
  return getNavigable(procedure) === true;
}

export function navigationPath<Input extends AnySchema>(
  procedure: Navigable<ProcedureContract<Input, AnySchema, ErrorMap>>,
  params: InferSchemaInput<Input> & Readonly<Record<string, string>>,
): string {
  const path = getOpenAPIMeta(procedure)?.path;

  if (path === undefined) throw new Error("A navigable procedure names no path");

  return path.replace(PATH_PARAMETER, (_, name: string) => {
    const value = params[name];

    if (value === undefined) throw new Error(`A navigation names no ${name}`);

    return encodeURIComponent(value);
  });
}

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
