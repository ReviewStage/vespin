import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, type Schema, type Scope } from "effect";
import { drawnAtEdges } from "./live-collection.js";
import {
  firstRead,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type SealedRead,
  type TxWait,
} from "./live-follow.js";

type Sealed<Answer> = Answer | { readonly failure: string };

export interface AutomationFollowDependencies<Part extends string, Rows> {
  readonly live: (poll: boolean, after?: string) => Effect.Effect<Sealed<SealedRead<Part>>>;
  readonly take: (rows: Rows) => Effect.Effect<void>;
  readonly unanswered: () => void;
  readonly gone?: () => void;
  readonly onTxWait?: (wait: TxWait | undefined) => void;
}

function goneWhereNotFound<Part extends string>(
  read: Sealed<SealedRead<Part>>,
): SealedRead<Part> | { readonly failure: string; readonly gone: boolean } {
  return "failure" in read
    ? { failure: read.failure, gone: read.failure === AUTOMATION_CALL_FAILURE.NOT_FOUND }
    : read;
}

export function followAutomationRead<Part extends string, Rows>(
  schema: Schema.Codec<Rows, unknown>,
  dependencies: AutomationFollowDependencies<Part, Rows>,
): Effect.Effect<void> {
  const attempt = Effect.gen(function* () {
    const sealed = yield* firstRead(dependencies.live(false));

    if ("failure" in sealed) {
      if (sealed.failure === LIVE_SIGNED_OUT.failure) return false;

      if (sealed.failure !== AUTOMATION_CALL_FAILURE.NOT_FOUND) {
        dependencies.unanswered();

        return true;
      }

      (dependencies.gone ?? dependencies.unanswered)();

      return false;
    }

    let endedBy: string | undefined;

    const noted = (read: Sealed<SealedRead<Part>>) => {
      if (
        endedBy === undefined &&
        "failure" in read &&
        (read.failure === AUTOMATION_CALL_FAILURE.NOT_FOUND ||
          read.failure === LIVE_SIGNED_OUT.failure)
      ) {
        endedBy = read.failure;
      }

      return goneWhereNotFound(read);
    };

    const { onTxWait } = dependencies;

    const gone = yield* followTakingRows(
      {
        poll: (after) => Effect.map(dependencies.live(true, after), noted),
        ...(onTxWait === undefined ? undefined : { onTxWait }),
      },
      sealed,
      schema,
      dependencies.take,
    ).pipe(
      Effect.as(false),
      Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
    );

    if (gone) {
      if (endedBy === AUTOMATION_CALL_FAILURE.NOT_FOUND) {
        (dependencies.gone ?? dependencies.unanswered)();
      }

      return false;
    }

    return true;
  });

  return restarting(attempt);
}

export function historyAtEdges<Rows, History>(
  build: (rows: Rows, now: number) => History,
  edge: (rows: Rows, now: number) => number | undefined,
  answered: (history: History) => void,
): Effect.Effect<(rows: Rows) => Effect.Effect<void>, never, Scope.Scope> {
  return Effect.gen(function* () {
    let taken: Option.Option<Rows> = Option.none();

    const drawn = yield* drawnAtEdges((at) => {
      if (Option.isNone(taken)) return undefined;
      answered(build(taken.value, at));

      return edge(taken.value, at);
    });

    return (rows) =>
      Effect.suspend(() => {
        taken = Option.some(rows);

        return drawn;
      });
  });
}
