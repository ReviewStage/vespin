import { Effect } from "effect";
import type { EntityPool, WriteDeclaration } from "./entity-pool.js";

export const ACT = {
  ROW_WRITE: "rowWrite",
  REMOTE_WORK: "remoteWork",
  DOCUMENT: "document",
  LOCAL_WRITE: "localWrite",
  READ: "read",
} as const;

export type Act = (typeof ACT)[keyof typeof ACT];

declare const DECLARED: unique symbol;

export type DeclaredHandler<Handler> = Handler & { readonly [DECLARED]: true };

export type DoorTable<
  Method extends string,
  Classes extends Readonly<Record<Method, Act>>,
  Handler,
> = {
  [Each in Method]?: Classes[Each] extends typeof ACT.ROW_WRITE
    ? DeclaredHandler<Handler>
    : Handler;
};

export function declaredMethod<Params, Context, Input, Refusal, Row extends object, Change, Answer>(
  pool: EntityPool,
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
  input: (params: Params, context: Context) => Effect.Effect<Input, Refusal>,
): DeclaredHandler<(params: Params, context: Context) => Effect.Effect<Answer, Refusal>> {
  const handler = (params: Params, context: Context) =>
    Effect.flatMap(input(params, context), (read) => pool.write(declaration, read));

  // SAFETY: the brand is a type no value carries, and it is given only here, in `declaredWrite`, `declaredEither`, and `declaredAfter`, each to a handler built from a write declaration, choosing among two, or waiting before one.
  return handler as DeclaredHandler<typeof handler>;
}

export function declaredWrite<
  Row extends object,
  Change,
  WriteInput,
  Answer,
  Input = WriteInput,
  Output = Answer,
  ReadRefusal = never,
  AnswerRefusal = never,
>(
  pool: EntityPool,
  declaration: WriteDeclaration<Row, Change, WriteInput, Answer>,
  steps: {
    readonly read?: (input: Input) => Effect.Effect<WriteInput, ReadRefusal>;
    readonly answered?: (answer: Answer) => Effect.Effect<Output, AnswerRefusal>;
    readonly within?: (
      input: Input,
      write: Effect.Effect<Output, ReadRefusal | AnswerRefusal>,
    ) => Effect.Effect<Output, ReadRefusal | AnswerRefusal>;
  } = {},
): DeclaredHandler<(input: Input) => Effect.Effect<Output, ReadRefusal | AnswerRefusal>> {
  // SAFETY: with no `read`, `Input` is the write's own input, by its default.
  const read = steps.read ?? ((input: Input) => Effect.succeed(input as Input & WriteInput));

  // SAFETY: with no `answered`, `Output` is the write's own answer, by its default.
  const answered =
    steps.answered ?? ((answer: Answer) => Effect.succeed(answer as Answer & Output));

  const within = steps.within ?? ((_input: Input, write) => write);

  const handler = (input: Input) =>
    within(
      input,
      Effect.suspend(() => read(input)).pipe(
        Effect.flatMap((written) => pool.write(declaration, written)),
        Effect.flatMap(answered),
      ),
    );

  // SAFETY: the brand is a type no value carries, and it is given only here, in `declaredMethod`, `declaredEither`, and `declaredAfter`, each to a handler built from a write declaration, choosing among two, or waiting before one.
  return handler as DeclaredHandler<typeof handler>;
}

export function declaredEither<Input, Output, Refusal>(
  chosen: (input: Input) => boolean,
  first: DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>>,
  second: DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>>,
): DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>> {
  const handler = (input: Input) =>
    Effect.suspend(() => (chosen(input) ? first(input) : second(input)));

  // SAFETY: the brand is a type no value carries, and the handler calls only the two declared handlers it was given.
  return handler as DeclaredHandler<typeof handler>;
}

export function declaredAfter<Input, Output, Refusal>(
  settled: Effect.Effect<void>,
  handler: DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>>,
): DeclaredHandler<(input: Input) => Effect.Effect<Output, Refusal>> {
  const after = (input: Input) =>
    Effect.andThen(
      settled,
      Effect.suspend(() => handler(input)),
    );

  // SAFETY: the brand is a type no value carries, and the handler runs only the declared handler it was given, once `settled` has.
  return after as DeclaredHandler<typeof after>;
}
