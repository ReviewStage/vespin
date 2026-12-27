import { Data, Duration, Effect, Exit, Option, Schema, Scope, Semaphore } from "effect";
import type { ManifestFile } from "./mirror-disk.js";
import {
  answerFor,
  type SpawnAskedProcess,
  type StandingProcess,
  spawnInto,
} from "./process-asking.js";

const MATCH_DEADLINE = Duration.minutes(2);

export const mirrorMatchRequestSchema = Schema.Struct({
  id: Schema.Number,
  root: Schema.String,
  listed: Schema.Array(Schema.String),
  files: Schema.Array(
    Schema.Struct({ path: Schema.String, size: Schema.Number, hash: Schema.String }),
  ),
});

export const mirrorForgetSchema = Schema.Struct({ forgotten: Schema.String });

export const mirrorMatchAnswerSchema = Schema.Struct({
  id: Schema.Number,
  asked: Schema.optionalKey(Schema.Array(Schema.String)),
});

export class MirrorMatchFailed extends Data.TaggedError("MirrorMatchFailed")<{
  readonly timedOut: boolean;
}> {}

export type MatchMirror = (
  root: string,
  listed: readonly string[],
  files: readonly ManifestFile[],
) => Effect.Effect<readonly string[], MirrorMatchFailed>;

export interface MirrorMatcher {
  readonly match: MatchMirror;
  readonly forget: (root: string) => Effect.Effect<void>;
}

type Sent = typeof mirrorMatchRequestSchema.Encoded | typeof mirrorForgetSchema.Encoded;

export type SpawnMirrorMatchProcess = SpawnAskedProcess<Sent>;

type Spawned = StandingProcess<Sent>;

const askedFor = (spawned: Spawned, id: number) =>
  Effect.map(answerFor(spawned.answers, id, mirrorMatchAnswerSchema), (answer) => answer?.asked);

export function mirrorMatchInProcess(
  spawn: SpawnMirrorMatchProcess,
): Effect.Effect<MirrorMatcher, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const oneAtATime = yield* Semaphore.make(1);
    let standing: Spawned | undefined;
    let lastId = 0;

    const retire = (spawned: Spawned) =>
      Effect.suspend(() => {
        if (standing === spawned) standing = undefined;

        return Scope.close(spawned.scope, Exit.void);
      });

    const matchInProcess = (
      root: string,
      listed: readonly string[],
      files: readonly ManifestFile[],
    ) =>
      Effect.gen(function* () {
        if (standing?.exited() === true) yield* retire(standing);
        const spawned = standing ?? (yield* spawnInto(scope, spawn));
        standing = spawned;
        lastId += 1;
        const id = lastId;

        const sent = yield* Effect.exit(
          Effect.try(() => spawned.child.send({ id, root, listed, files })),
        );

        const asked = Exit.isSuccess(sent)
          ? yield* Effect.timeoutOption(askedFor(spawned, id), MATCH_DEADLINE)
          : Option.none();

        if (Option.isSome(asked) && asked.value !== undefined) return asked.value;

        if (Option.isSome(asked) && !spawned.exited()) {
          return yield* Effect.fail(new MirrorMatchFailed({ timedOut: false }));
        }

        yield* retire(spawned);

        return yield* Effect.fail(new MirrorMatchFailed({ timedOut: Option.isNone(asked) }));
      });

    const match: MatchMirror = (root, listed, files) =>
      oneAtATime.withPermit(
        Effect.catchDefect(matchInProcess(root, listed, files), () =>
          Effect.fail(new MirrorMatchFailed({ timedOut: false })),
        ),
      );

    const forget = (root: string) =>
      Effect.ignore(Effect.try(() => standing?.child.send({ forgotten: root })));

    return { match, forget };
  });
}
