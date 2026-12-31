import {
  type AnyProcedureContract,
  type InferSchemaInput,
  type InferSchemaOutput,
  ProcedureContract,
  type RouterContract,
} from "@orpc/contract";
import { Predicate, Schema } from "effect";
import { ANY_PROCEDURE_REFUSALS } from "./contract/base.js";
import { HOSTED_REFUSAL_DATA, refusalCarriesData } from "./contract/errors.js";
import { procedureOutputWire } from "./contract/output-wire.js";
import { type FailureFacts, failureFactsSchema } from "./failure-facts.js";
import type { HostedApiError } from "./service-wire.js";

export const HOSTED_CALL_FAILURE = {
  UNANSWERED: "unanswered",
} as const;

export type HostedRenames = Readonly<Partial<Record<HostedApiError, string>>>;

export type NoRenames = Readonly<Record<never, never>>;

export interface HostedReading<As extends HostedRenames = NoRenames> {
  readonly as?: As;
}

type AnyProcedureRefusal = (typeof ANY_PROCEDURE_REFUSALS)[number];

type Named<Declared, As> = Exclude<Declared, AnyProcedureRefusal> | Extract<Declared, keyof As>;

type Spelled<Slug, As> = Slug extends keyof As ? Extract<As[Slug], string> : Extract<Slug, string>;

type DataOf<Slug> = Slug extends keyof typeof HOSTED_REFUSAL_DATA
  ? (typeof HOSTED_REFUSAL_DATA)[Slug]["Type"]
  : NoRenames;

type DataFieldsOf<Slug> = Slug extends keyof typeof HOSTED_REFUSAL_DATA
  ? (typeof HOSTED_REFUSAL_DATA)[Slug]["fields"]
  : never;

export type Merged<Union> = (Union extends unknown ? (record: Union) => void : never) extends (
  record: infer Record,
) => void
  ? Record
  : never;

/** @public */
export interface HostedUnansweredFailure {
  readonly failure: typeof HOSTED_CALL_FAILURE.UNANSWERED;
  readonly cause?: FailureFacts;
}

type Refused<Slug, As> = Slug extends string
  ? { readonly failure: Spelled<Slug, As> } & DataOf<Slug>
  : never;

export type HostedFailed<Declared, As = NoRenames> =
  | Refused<Named<Declared, As>, As>
  | HostedUnansweredFailure;

type FailureOf<Declared, As> =
  | Spelled<Named<Declared, As>, As>
  | typeof HOSTED_CALL_FAILURE.UNANSWERED;

type DeclaredIn<Group> =
  Group extends ProcedureContract<infer _Input, infer _Output, infer Errors>
    ? keyof Errors & HostedApiError
    : { [Key in keyof Group]: DeclaredIn<Group[Key]> }[keyof Group];

type ConstantName<Spelling extends string> = Spelling extends `${infer Head}-${infer Tail}`
  ? `${Uppercase<Head>}_${ConstantName<Tail>}`
  : Uppercase<Spelling>;

export type HostedFailureSet<Failure extends string> = {
  readonly [Spelling in Failure as ConstantName<Spelling>]: Spelling;
};

export type HostedAnswerView<Procedure, As> =
  Procedure extends ProcedureContract<infer _Input, infer Output, infer _Errors>
    ? Schema.Union<
        readonly [
          Schema.Codec<InferSchemaInput<Output>, InferSchemaOutput<Output>>,
          Schema.Struct<
            {
              readonly failure: Schema.Literals<
                ReadonlyArray<FailureOf<DeclaredIn<Procedure>, As>>
              >;
              readonly cause: Schema.optionalKey<Schema.Codec<FailureFacts>>;
            } & Merged<DataFieldsOf<Named<DeclaredIn<Procedure>, As>>>
          >,
        ]
      >
    : never;

export function spelledFailure(
  refusal: HostedApiError,
  reading: HostedReading<HostedRenames>,
): string | undefined {
  const renamed = reading.as?.[refusal];

  if (renamed !== undefined) return renamed;

  return ANY_PROCEDURE_REFUSALS.some((any) => any === refusal) ? undefined : refusal;
}

function proceduresIn(group: RouterContract): readonly AnyProcedureContract[] {
  if (group instanceof ProcedureContract) return [group];

  if (!Predicate.isObjectOrArray(group)) return [];

  return Object.values(group).flatMap(proceduresIn);
}

function declaredBy(procedures: readonly AnyProcedureContract[]): readonly HostedApiError[] {
  const declared = new Set<HostedApiError>();

  for (const procedure of procedures) {
    for (const refusal of Object.keys(procedure["~orpc"].errorMap)) {
      // SAFETY: every hosted procedure declares its refusals from the one map, keyed by `HostedApiError`.
      declared.add(refusal as HostedApiError);
    }
  }

  return [...declared];
}

function failuresOf(
  procedures: readonly AnyProcedureContract[],
  reading: HostedReading<HostedRenames>,
): readonly string[] {
  const spelled = declaredBy(procedures).flatMap((refusal) => {
    const failure = spelledFailure(refusal, reading);

    return failure === undefined ? [] : [failure];
  });

  return [...new Set([...spelled, HOSTED_CALL_FAILURE.UNANSWERED])];
}

export function failureSetOf<
  Group extends RouterContract,
  const As extends HostedRenames = NoRenames,
>(
  group: Group,
  reading: HostedReading<As> = {},
): HostedFailureSet<FailureOf<DeclaredIn<Group>, As>> {
  const entries = failuresOf(proceduresIn(group), reading).map(
    (failure) => [failure.toUpperCase().replaceAll("-", "_"), failure] as const,
  );

  // SAFETY: each entry is a failure the group's refusals spell, under its constant's name, as the type spells them.
  return Object.fromEntries(entries) as HostedFailureSet<FailureOf<DeclaredIn<Group>, As>>;
}

export function answerView<
  Procedure extends AnyProcedureContract,
  const As extends HostedRenames = NoRenames,
>(procedure: Procedure, reading?: HostedReading<As>): HostedAnswerView<Procedure, As>;

export function answerView(
  procedure: AnyProcedureContract,
  reading: HostedReading<HostedRenames> = {},
): Schema.Top {
  const output = procedureOutputWire(procedure);

  if (output === undefined) throw new TypeError("A hosted procedure's output is a wire schema");

  const named = declaredBy([procedure]).filter(
    (refusal) => spelledFailure(refusal, reading) !== undefined,
  );

  const dataFields = named.flatMap((refusal) =>
    refusalCarriesData(refusal) ? Object.entries(HOSTED_REFUSAL_DATA[refusal].fields) : [],
  );

  const failed = Schema.Struct({
    failure: Schema.Literals(failuresOf([procedure], reading)),
    cause: Schema.optionalKey(failureFactsSchema),
    ...Object.fromEntries(dataFields),
  });

  return Schema.Union([output, failed]);
}
