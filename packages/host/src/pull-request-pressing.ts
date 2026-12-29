import { Effect, Exit, MutableHashMap, Option, Semaphore } from "effect";
import type { RepositoryPullRequestKey } from "./pull-request-parts.js";

interface Pressed<Press, Stood> {
  readonly press: Press;
  stood: Stood;
  taken: boolean;
  readSince: boolean;
}

interface PressedOver<Rows, Press, Stood> {
  readonly paged: (
    key: RepositoryPullRequestKey,
    step: (rows: Rows | undefined) => Rows | undefined,
  ) => boolean;
  readonly rowsOf: (key: RepositoryPullRequestKey) => Rows | undefined;
  readonly same: (one: Press, other: Press) => boolean;
  readonly stoodIn: (rows: Rows | undefined, press: Press) => Stood;
  readonly standsAs: (press: Press) => Stood;
  readonly laid: (rows: Rows, press: Press, stood: Stood) => Rows;
  readonly repeated?: (press: Press, latest: Press) => Press;
}

export interface PressWrite<Press, Answer> {
  readonly send: (press: Press) => Effect.Effect<Answer>;
  readonly took: (answer: Answer) => boolean;
}

export interface PullRequestPresses<Rows, Press> {
  readonly press: <Answer>(
    key: RepositoryPullRequestKey,
    press: Press,
    write: PressWrite<Press, Answer>,
  ) => Effect.Effect<Answer>;
  readonly reading: (key: RepositoryPullRequestKey) => void;
  readonly landed: (key: RepositoryPullRequestKey, rows: Rows) => Rows;
  readonly clear: () => void;
}

export function pullRequestPresses<Rows, Press, Stood>(
  over: () => PressedOver<Rows, Press, Stood>,
): Effect.Effect<PullRequestPresses<Rows, Press>> {
  return Effect.gen(function* () {
    const held = MutableHashMap.empty<RepositoryPullRequestKey, readonly Pressed<Press, Stood>[]>();

    const inTurn = yield* Semaphore.make(1);

    const on = (key: RepositoryPullRequestKey) =>
      Option.getOrElse(MutableHashMap.get(held, key), (): readonly Pressed<Press, Stood>[] => []);

    const kept = (
      key: RepositoryPullRequestKey,
      keeps: (pressed: Pressed<Press, Stood>) => boolean,
    ) => {
      const left = on(key).filter(keeps);

      if (left.length === 0) MutableHashMap.remove(held, key);
      else MutableHashMap.set(held, key, left);
    };

    const allLaid = (key: RepositoryPullRequestKey, rows: Rows) =>
      on(key).reduce((laid, { press }) => over().laid(laid, press, over().standsAs(press)), rows);

    const relaid = (key: RepositoryPullRequestKey, press: Press, stood: Stood) =>
      over().paged(key, (rows) =>
        rows === undefined ? undefined : allLaid(key, over().laid(rows, press, stood)),
      );

    return {
      press: (key, asked, { send, took }) =>
        Effect.suspend(() => {
          const { same, stoodIn, standsAs, rowsOf, repeated } = over();
          const latest = on(key).findLast(({ press }) => same(press, asked));
          const press = latest === undefined ? asked : (repeated?.(asked, latest.press) ?? asked);

          const pressed: Pressed<Press, Stood> = {
            press,
            stood: latest === undefined ? stoodIn(rowsOf(key), press) : latest.stood,
            taken: false,
            readSince: false,
          };

          MutableHashMap.set(held, key, [...on(key), pressed]);
          relaid(key, press, standsAs(press));

          return Effect.onExit(inTurn.withPermits(1)(send(press)), (exit) =>
            Effect.sync(() => {
              if (Exit.isSuccess(exit) && took(exit.value)) {
                pressed.taken = true;

                for (const each of on(key)) {
                  if (same(each.press, press)) each.stood = standsAs(press);
                }

                return;
              }

              kept(key, (each) => each !== pressed);
              relaid(key, press, pressed.stood);
            }),
          );
        }),
      reading: (key) => {
        for (const pressed of on(key)) if (pressed.taken) pressed.readSince = true;
      },
      landed: (key, rows) => {
        kept(key, ({ readSince }) => !readSince);

        return allLaid(key, rows);
      },
      clear: () => MutableHashMap.clear(held),
    };
  });
}
