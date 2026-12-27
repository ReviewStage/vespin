import {
  type AnySchema,
  defineMeta,
  type ErrorMap,
  type Meta,
  type ProcedureContractBuilderWithInputOutput,
} from "@orpc/contract";

declare const NAVIGABLE: unique symbol;

export type Navigable<Procedure> = Procedure & { readonly [NAVIGABLE]: true };

const [navigableMeta, getNavigable] = defineMeta(
  "navigable",
  (incoming: true, _current: true | undefined) => incoming,
);

export { navigableMeta };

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
