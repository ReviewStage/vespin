import "@orpc/experimental-effect/extensions/input-output";
import type {
  AnyProcedureContract,
  ContractBuilder,
  ErrorMap,
  InitialInputSchema,
  ProcedureContract,
  Schema as StandardSchema,
} from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { Schema } from "effect";
import type { OperationTable } from "./define-operations.js";
import { type AnsweredOnce, isAnsweredOnce, type Operation } from "./operation.js";

export type OperationInput<Entry extends Operation> = Entry extends {
  readonly input: Schema.Codec<infer Type, infer Encoded>;
}
  ? StandardSchema<Encoded, Type>
  : InitialInputSchema;

export type OperationProcedure<
  Entry extends Operation,
  Errors extends ErrorMap,
> = ProcedureContract<
  OperationInput<Entry>,
  StandardSchema<Entry["output"]["Type"], Entry["output"]["Encoded"]>,
  Errors
>;

type ResourceOf<Name> = Name extends `${infer Resource}.${string}` ? Resource : never;

type AnsweredOnceName<Table extends OperationTable> = keyof {
  readonly [Name in keyof Table as Table[Name] extends AnsweredOnce ? Name : never]: Name;
};

export type OperationContract<Table extends OperationTable, Errors extends ErrorMap> = {
  readonly [Resource in ResourceOf<AnsweredOnceName<Table>>]: {
    readonly [Name in AnsweredOnceName<Table> as Name extends `${Resource}.${infer Procedure}`
      ? Procedure
      : never]: OperationProcedure<Table[Name], Errors>;
  };
};

export function toProcedure<Entry extends AnsweredOnce, Errors extends ErrorMap>(
  operation: Entry,
  base: ContractBuilder<Errors>,
): OperationProcedure<Entry, Errors> {
  const { method, path, input } = operation;
  const answering = base.meta(openapi({ method, path })).output(Schema.flip(operation.output));

  const procedure: AnyProcedureContract = input === undefined ? answering : answering.input(input);

  // SAFETY: the procedure holds the entry's own schemas, its output flipped to be encoded.
  return procedure as OperationProcedure<Entry, Errors>;
}

export function toContract<Table extends OperationTable, Errors extends ErrorMap>(
  table: Table,
  base: ContractBuilder<Errors>,
): OperationContract<Table, Errors> {
  const resources: Record<string, Record<string, OperationProcedure<Operation, Errors>>> = {};

  for (const operation of Object.values<Operation>(table).filter(isAnsweredOnce)) {
    const dot = operation.name.indexOf(".");

    if (dot === -1) throw new Error(`Operation ${operation.name} names no resource`);
    const resource = operation.name.slice(0, dot);

    resources[resource] = {
      ...resources[resource],
      [operation.name.slice(dot + 1)]: toProcedure(operation, base),
    };
  }

  // SAFETY: each procedure is held under the resource and procedure its operation's name joins.
  return resources as OperationContract<Table, Errors>;
}
