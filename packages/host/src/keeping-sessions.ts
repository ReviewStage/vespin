import { Deferred, Effect } from "effect";

export type KeepingSession = Deferred.Deferred<boolean>;

export interface KeepingSessions {
  readonly known: Effect.Effect<void>;
  readonly begun: () => KeepingSession;
  readonly current: (session: KeepingSession) => boolean;
  readonly opened: (session: KeepingSession) => Effect.Effect<void>;
  readonly departed: Effect.Effect<void>;
}

export function keepingSessions(
  switched: boolean,
  signedIn: () => boolean,
): Effect.Effect<KeepingSessions> {
  return Effect.gen(function* () {
    let session = yield* Deferred.make<boolean>();

    if (!switched) yield* Deferred.succeed(session, true);

    const known = Effect.suspend(() => {
      if (!signedIn()) return Effect.void;
      const waited = session;

      return Effect.flatMap(Deferred.await(waited), (opened) =>
        opened && waited === session ? Effect.void : Effect.interrupt,
      );
    });

    const departed = Effect.suspend(() => {
      if (!switched) return Effect.void;
      const left = session;

      return Effect.flatMap(Deferred.make<boolean>(), (next) => {
        session = next;

        return Deferred.succeed(left, false);
      });
    });

    return {
      known,
      begun: () => session,
      current: (asked) => asked === session,
      opened: (asked) => Deferred.succeed(asked, true),
      departed,
    };
  });
}
