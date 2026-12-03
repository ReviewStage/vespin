import { Duration, Effect, type Scope, Stream } from "effect";

const ZONE_CHECK_EVERY = Duration.minutes(5);

export interface TimeZoneKeeper<R> {
  readonly zone: () => string;
  readonly account: () => string | undefined;
  readonly write: (zone: string) => Effect.Effect<boolean, never, R>;
  readonly focused: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
}

export function keepTimeZone<R>(
  keeper: TimeZoneKeeper<R>,
): Effect.Effect<void, never, R | Scope.Scope> {
  return Effect.gen(function* () {
    let kept: { readonly account: string; readonly zone: string } | undefined;

    const check = Effect.gen(function* () {
      const account = keeper.account();
      const zone = keeper.zone();

      if (account === undefined || (kept?.account === account && kept.zone === zone)) return;

      if (yield* keeper.write(zone)) kept = { account, zone };
    });

    const focused = yield* keeper.focused;

    yield* Stream.runForEach(Stream.merge(Stream.tick(ZONE_CHECK_EVERY), focused), () => check);
  });
}
