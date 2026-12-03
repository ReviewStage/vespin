/**
 * door.ts -- what each method a client asks of the host does, said once, and the one way a row write's method is served: from its write declaration.
 *
 * A host classifies every method it answers (`ACT`) in one map, and types
 * its handler table by that map (`DoorTable`). A row write's method then
 * takes only a handler `declaredMethod` built from a write declaration, which
 * draws the write over the pool at once; a handler written by hand does not
 * compile. A host's declared act that writes a row is held the same way, by
 * a handler `declaredWrite` built, or one `declaredEither` chose among two
 * such. The brand that tells the two apart is a type alone, which only
 * `declaredMethod`, `declaredWrite`, and `declaredEither` give.
 */

import { Effect } from "effect";
import type { EntityPool, WriteDeclaration } from "./entity-pool.js";

/** What a method does, which decides how its handler may be built. */
export const ACT = {
  /** Writes a row a read holds: drawn over the pool at once, so served only from a write declaration. */
  ROW_WRITE: "rowWrite",
  /** Work whose outcome only the service can say, as a start or a message: it draws its intent and waits for the outcome. */
  REMOTE_WORK: "remoteWork",
  /** Text the editor draws itself and the service merges as a patch, never a row of the pool. */
  DOCUMENT: "document",
  /** A write to what the host keeps itself, as a setting of this machine. */
  LOCAL_WRITE: "localWrite",
  /** Reads, follows, or lets go of what the service holds, writing nothing. */
  READ: "read",
} as const;

export type Act = (typeof ACT)[keyof typeof ACT];

/** The brand of a handler built from a write declaration: a type no value carries, so only `declaredMethod` and `declaredWrite` give it. */
declare const DECLARED: unique symbol;

/** A method handler `declaredMethod` built from a write declaration, the one a declared row write's method takes. */
export type DeclaredHandler<Handler> = Handler & { readonly [DECLARED]: true };

/** A handler table whose row writes take only a `DeclaredHandler`, and whose every other method takes any `Handler`. */
export type DoorTable<
  Method extends string,
  Classes extends Readonly<Record<Method, Act>>,
  Handler,
> = {
  [Each in Method]?: Classes[Each] extends typeof ACT.ROW_WRITE
    ? DeclaredHandler<Handler>
    : Handler;
};

/** A row write's handler: its params read as `declaration`'s input, and that written on `pool`, answering what the write answers. */
export function declaredMethod<Params, Context, Input, Refusal, Row extends object, Change, Answer>(
  pool: EntityPool,
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
  input: (params: Params, context: Context) => Effect.Effect<Input, Refusal>,
): DeclaredHandler<(params: Params, context: Context) => Effect.Effect<Answer, Refusal>> {
  const handler = (params: Params, context: Context) =>
    Effect.flatMap(input(params, context), (read) => pool.write(declaration, read));

  // SAFETY: the brand is a type no value carries, and it is given only here, in `declaredWrite`, and in `declaredEither`, each to a handler built from a write declaration or choosing among two.
  return handler as DeclaredHandler<typeof handler>;
}

/**
 * A row write's handler for a caller that hands it its input already read:
 * that input written on `pool`, answering what the write answers. Where the
 * write's own input is made from it, as an id minted or a row built,
 * `read` makes it first; where the caller answers other than the write
 * does, `answered` makes that of the write's answer. A refusal of either
 * step's is the handler's.
 */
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
  } = {},
): DeclaredHandler<(input: Input) => Effect.Effect<Output, ReadRefusal | AnswerRefusal>> {
  // SAFETY: with no `read`, `Input` is the write's own input, by its default.
  const read = steps.read ?? ((input: Input) => Effect.succeed(input as Input & WriteInput));

  // SAFETY: with no `answered`, `Output` is the write's own answer, by its default.
  const answered =
    steps.answered ?? ((answer: Answer) => Effect.succeed(answer as Answer & Output));

  const handler = (input: Input) =>
    read(input).pipe(
      Effect.flatMap((written) => pool.write(declaration, written)),
      Effect.flatMap(answered),
    );

  // SAFETY: the brand is a type no value carries, and it is given only here, in `declaredMethod`, and in `declaredEither`, each to a handler built from a write declaration or choosing among two.
  return handler as DeclaredHandler<typeof handler>;
}

/**
 * A row write's handler that writes each input through one of two declared
 * handlers, `first` where `chosen` says so and `second` otherwise, as a
 * write drawn over another kind while an experiment stands asks. Note that
 * it is declared, since each handler it may call is.
 */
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
