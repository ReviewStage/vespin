import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, type HostedRefusal } from "./http-effect.js";

export function ownRowOfClientId<Row, E, R>(
  standing: Effect.Effect<Option.Option<Row>, E, R>,
  isOwn: (row: Row) => boolean,
): Effect.Effect<Option.Option<Row>, E | HostedRefusal, R> {
  return Effect.flatMap(standing, (found) =>
    Option.isSome(found) && !isOwn(found.value)
      ? Effect.fail(HOSTED_REFUSAL.ID_TAKEN)
      : Effect.succeed(found),
  );
}
