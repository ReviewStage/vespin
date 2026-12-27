import "@orpc/experimental-effect/extensions/input-output";
import type {
  AnyProcedureContract,
  ContractBuilder,
  ErrorMap,
  ErrorMapItem,
  InitialInputSchema,
  MergedErrorMap,
  ProcedureContract,
  Schema as StandardSchema,
} from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { Schema, Struct } from "effect";
import type { AdminError } from "../admin/admin-error.js";
import type { HostedApiError } from "../hosted-api-error.js";
import { bodyCap } from "./body-cap.js";
import type { OperationTable } from "./define-operations.js";
import { mutationMeta } from "./mutation-meta.js";
import { type Navigable, navigableMeta } from "./navigable.js";
import {
  type AnsweredOnce,
  isAnsweredOnce,
  OPERATION_KIND,
  type Operation,
  UNDECLARED_OUTPUT,
} from "./operation.js";

export type OperationInput<Entry extends Operation> = Entry extends {
  readonly input: Schema.Codec<infer Type, infer Encoded>;
}
  ? StandardSchema<Encoded, Type>
  : InitialInputSchema;

export type HostedErrorMap = Readonly<Record<HostedApiError | AdminError, ErrorMapItem>>;

type RefusedBy<Entry extends Operation> = Entry extends {
  readonly refuses: readonly (infer Slug extends keyof HostedErrorMap)[];
}
  ? Slug
  : never;

type NavigatedAs<Entry extends Operation, Procedure> = Entry extends { readonly navigable: true }
  ? Navigable<Procedure>
  : Procedure;

export type OperationProcedure<
  Entry extends Operation,
  Errors extends ErrorMap,
  Refusals extends HostedErrorMap,
> = NavigatedAs<
  Entry,
  ProcedureContract<
    OperationInput<Entry>,
    StandardSchema<Entry["output"]["Type"], Entry["output"]["Encoded"]>,
    MergedErrorMap<Errors, Pick<Refusals, RefusedBy<Entry>>>
  >
>;

type ResourceOf<Name> = Name extends `${infer Resource}.${string}` ? Resource : never;

type AnsweredOnceName<Table extends OperationTable> = keyof {
  readonly [Name in keyof Table as Table[Name] extends AnsweredOnce ? Name : never]: Name;
};

export type OperationContract<
  Table extends OperationTable,
  Errors extends ErrorMap,
  Refusals extends HostedErrorMap,
> = {
  readonly [Resource in ResourceOf<AnsweredOnceName<Table>>]: {
    readonly [Name in AnsweredOnceName<Table> as Name extends `${Resource}.${infer Procedure}`
      ? Procedure
      : never]: OperationProcedure<Table[Name], Errors, Refusals>;
  };
};

export function toProcedure<
  Entry extends AnsweredOnce,
  Errors extends ErrorMap,
  Refusals extends HostedErrorMap,
>(
  operation: Entry,
  base: ContractBuilder<Errors>,
  refusals: Refusals,
): OperationProcedure<Entry, Errors, Refusals> {
  const { method, path, input, output, bodyCapBytes, refuses = [] } = operation;
  const { inputStructure, outputStructure, successStatus } = operation;

  const routed = base.errors(Struct.pick(refusals, refuses)).meta(
    openapi({
      method,
      path,
      ...(inputStructure === undefined ? undefined : { inputStructure }),
      ...(outputStructure === undefined ? undefined : { outputStructure }),
      ...(successStatus === undefined ? undefined : { successStatus }),
    }),
  );

  const capped = bodyCapBytes === undefined ? routed : routed.meta(bodyCap(bodyCapBytes));
  const navigated = operation.navigable === true ? capped.meta(navigableMeta(true)) : capped;

  const marked =
    operation.kind === OPERATION_KIND.MUTATION ? navigated.meta(mutationMeta(true)) : navigated;

  const answering = marked.output(Schema.flip(output));

  const undeclared: AnyProcedureContract = input === undefined ? marked : marked.input(input);
  const declared: AnyProcedureContract = input === undefined ? answering : answering.input(input);

  const procedure = output === UNDECLARED_OUTPUT ? undeclared : declared;

  // SAFETY: the procedure holds the entry's own schemas, its output flipped to be encoded, and the refusals it names.
  return procedure as OperationProcedure<Entry, Errors, Refusals>;
}

export function toContract<
  Table extends OperationTable,
  Errors extends ErrorMap,
  Refusals extends HostedErrorMap,
>(
  table: Table,
  base: ContractBuilder<Errors>,
  refusals: Refusals,
): OperationContract<Table, Errors, Refusals> {
  const resources: Record<string, Record<string, AnyProcedureContract>> = {};

  for (const operation of Object.values<Operation>(table).filter(isAnsweredOnce)) {
    const dot = operation.name.indexOf(".");

    if (dot === -1) throw new Error(`Operation ${operation.name} names no resource`);
    const resource = operation.name.slice(0, dot);

    resources[resource] = {
      ...resources[resource],
      [operation.name.slice(dot + 1)]: toProcedure(operation, base, refusals),
    };
  }

  // SAFETY: each procedure is held under the resource and procedure its operation's name joins.
  return resources as OperationContract<Table, Errors, Refusals>;
}
