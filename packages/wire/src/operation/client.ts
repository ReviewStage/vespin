import { Data, Effect, Schema } from "effect";
import type { UnparsedWireValue } from "../json.js";
import type { OperationTable } from "./define-operations.js";
import {
  type AnsweredOnce,
  isAnsweredOnce,
  type OPERATION_KIND,
  type Operation,
} from "./operation.js";

export const OPERATION_PART = {
  INPUT: "input",
  OUTPUT: "output",
} as const;

export class OperationMismatch extends Data.TaggedError("OperationMismatch")<{
  readonly operation: string;
  readonly part: (typeof OPERATION_PART)[keyof typeof OPERATION_PART];
}> {}

export interface OperationSent {
  readonly idempotencyKey?: string;
}

type MutationSent = Required<OperationSent>;

type SentBeside<Kind extends Operation["kind"]> = Kind extends typeof OPERATION_KIND.MUTATION
  ? [sent: MutationSent]
  : [];

export type OperationTransport<Failure, Requirements> = (
  operation: AnsweredOnce,
  input: UnparsedWireValue,
  sent: OperationSent,
) => Effect.Effect<unknown, Failure, Requirements>;

type InputArguments<Entry extends Operation> = Entry extends {
  readonly input: Schema.Codec<infer Input, unknown>;
}
  ? [input: Input]
  : [];

type OperationArguments<Entry extends Operation> = Entry extends {
  readonly kind: typeof OPERATION_KIND.MUTATION;
  readonly input: undefined;
}
  ? [input: undefined, sent: MutationSent]
  : [...InputArguments<Entry>, ...SentBeside<Entry["kind"]>];

type OperationClient<Table extends OperationTable, Failure, Requirements> = {
  readonly [Name in keyof Table as Table[Name] extends AnsweredOnce ? Name : never]: (
    ...args: OperationArguments<Table[Name]>
  ) => Effect.Effect<Table[Name]["output"]["Type"], Failure | OperationMismatch, Requirements>;
};

export function operationCall<
  Kind extends AnsweredOnce["kind"],
  Input,
  Output,
  Failure,
  Requirements,
>(
  operation: AnsweredOnce & {
    readonly kind: Kind;
    readonly input?: Schema.Codec<Input, unknown> | undefined;
    readonly output: Schema.Codec<Output, unknown>;
  },
  transport: OperationTransport<Failure, Requirements>,
) {
  const encode = Schema.encodeUnknownEffect(operation.input ?? Schema.Undefined);
  const decode = Schema.decodeUnknownEffect(operation.output);

  const mismatch = (part: OperationMismatch["part"]) => () =>
    new OperationMismatch({ operation: operation.name, part });

  return Effect.fnUntraced(function* (input: Input, ...beside: SentBeside<Kind>) {
    const [sent = {}]: [sent?: OperationSent] = beside;
    const encoded = yield* Effect.mapError(encode(input), mismatch(OPERATION_PART.INPUT));
    // SAFETY: an operation's input schema encodes to the JSON its request carries.
    const answer = yield* transport(operation, encoded as UnparsedWireValue, sent);

    return yield* Effect.mapError(decode(answer), mismatch(OPERATION_PART.OUTPUT));
  });
}

export function operationClient<const Table extends OperationTable, Failure, Requirements>(
  table: Table,
  transport: OperationTransport<Failure, Requirements>,
): OperationClient<Table, Failure, Requirements> {
  const calls = Object.values(table)
    .filter(isAnsweredOnce)
    .map((operation) => [operation.name, operationCall(operation, transport)]);

  // SAFETY: each call is held under its operation's name and runs that operation's own schemas.
  return Object.fromEntries(calls) as OperationClient<Table, Failure, Requirements>;
}
