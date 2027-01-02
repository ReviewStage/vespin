import { Clock, Duration, Effect, Option, Predicate, type Scope, type Tracer } from "effect";
import { poolWaitCounted } from "./database-metrics.js";

const CHECKOUT_SPAN = "db.pool.checkout";

const CHECKOUT_ATTRIBUTE = {
  MAX: "db.pool.max",
  OPENED: "db.pool.opened",
  WAITED_MS: "db.pool.waited_ms",
  IN_USE: "db.pool.in_use",
  HOLDERS: "db.pool.holders",
} as const;

const HOLDERS_NAMED_AFTER = Duration.millis(200);

const UNNAMED_HOLDER = "unnamed";

const NANOS_PER_MILLI = 1_000_000n;

const monotonicMillis = Effect.map(Clock.monotonicTimeNanos, (nanos) =>
  Number(nanos / NANOS_PER_MILLI),
);

interface Holder {
  readonly name: string;
  readonly since: number;
}

function namesUp(span: Tracer.AnySpan): string[] {
  const names: string[] = [];
  let at: Option.Option<Tracer.AnySpan> = Option.some(span);

  while (Option.isSome(at) && Predicate.isTagged(at.value, "Span")) {
    names.push(at.value.name);
    at = at.value.parent;
  }

  return names;
}

function holderNameOf(span: Tracer.AnySpan, statementSpan: string): string {
  const names = namesUp(span).filter((name) => name !== statementSpan);
  const nearest = names[0];
  const outermost = names.at(-1);

  if (nearest === undefined || outermost === undefined) return UNNAMED_HOLDER;

  return nearest === outermost ? nearest : `${outermost} > ${nearest}`;
}

function heldBy(holders: readonly Holder[], at: number): string {
  return holders.map((holder) => `${holder.name} ${at - holder.since}ms`).join(", ");
}

export function watchedCheckouts(max: number, statementSpan: string) {
  const holders = new Set<Holder>();
  const handedOut = new WeakSet<object>();
  const namedAfter = Duration.toMillis(HOLDERS_NAMED_AFTER);

  const holderName = Effect.match(Effect.currentParentSpan, {
    onFailure: () => UNNAMED_HOLDER,
    onSuccess: (span) => holderNameOf(span, statementSpan),
  });

  return <C extends object, E>(
    take: Effect.Effect<C, E, Scope.Scope>,
  ): Effect.Effect<C, E, Scope.Scope> =>
    Effect.flatMap(holderName, (name) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const began = yield* monotonicMillis;
          const inUse = holders.size;
          const blocking = [...holders];
          const taken = yield* Effect.exit(restore(take));
          const handed = yield* monotonicMillis;
          const waited = handed - began;

          poolWaitCounted(waited);
          yield* Effect.annotateCurrentSpan({
            [CHECKOUT_ATTRIBUTE.WAITED_MS]: waited,
            [CHECKOUT_ATTRIBUTE.IN_USE]: inUse,
          });

          if (waited >= namedAfter) {
            const holding = heldBy(blocking, began);

            yield* Effect.annotateCurrentSpan(CHECKOUT_ATTRIBUTE.HOLDERS, holding);
            yield* Effect.annotateLogs(
              Effect.logWarning("a database checkout waited long for a connection"),
              { waitMs: waited, inUse, holders: holding },
            );
          }

          const connection = yield* taken;
          const holder: Holder = { name, since: handed };

          yield* Effect.annotateCurrentSpan(CHECKOUT_ATTRIBUTE.OPENED, !handedOut.has(connection));

          handedOut.add(connection);
          holders.add(holder);
          yield* Effect.addFinalizer(() => Effect.sync(() => holders.delete(holder)));

          return connection;
        }),
      ).pipe(Effect.withSpan(CHECKOUT_SPAN, { attributes: { [CHECKOUT_ATTRIBUTE.MAX]: max } })),
    );
}
