import "@orpc/experimental-effect/extensions/input-output";
import {
  type AnySchema,
  type ErrorMap,
  type InferSchemaInput,
  oc,
  type ProcedureContract,
} from "@orpc/contract";
import { getOpenAPIMeta } from "@orpc/openapi";
import {
  bodyCap,
  exactBodyInput,
  exactInput,
  getBodyCap,
  isNavigable,
  type Navigable,
  navigable,
} from "@repo/wire/operation";
import { HOSTED_API_ERROR, type HostedApiError } from "../service-wire.js";
import { HOSTED_ERRORS } from "./errors.js";

export { bodyCap, exactBodyInput, exactInput, getBodyCap, isNavigable, navigable };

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

const PATH_PARAMETER = /\{([^}]+)\}/gu;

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
