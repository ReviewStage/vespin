import { Effect, MutableHashMap, Option } from "effect";
import { FRESH_FROM, type Freshened, freshOnce } from "./fresh.js";
import { countLook, LOOK_KIND } from "./tail.js";

export interface LookKey {
  readonly read: string;
  readonly viewer: string;
  readonly params: Readonly<Record<string, string>>;
  readonly asked: Readonly<Record<string, string | undefined>>;
}

interface Sharing {
  refs: number;
  readonly look: Effect.Effect<Freshened<unknown>, unknown, unknown>;
}

const sharings = MutableHashMap.empty<LookKey, Sharing>();

function sharingOf<A, E, R>(key: LookKey, look: Effect.Effect<A, E, R>): Sharing {
  const standing = MutableHashMap.get(sharings, key);

  if (Option.isSome(standing)) return standing.value;
  const sharing: Sharing = { refs: 0, look: freshOnce(look) };
  MutableHashMap.set(sharings, key, sharing);

  return sharing;
}

export function sharedLook<A, E, R>(
  key: LookKey,
  look: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  return Effect.acquireUseRelease(
    Effect.sync(() => {
      const sharing = sharingOf(key, look);
      sharing.refs += 1;

      return sharing;
    }),
    (sharing) =>
      Effect.tap(
        // SAFETY: a sharing is made from, and only ever run as, the look its key names, whose types are these.
        sharing.look as Effect.Effect<Freshened<A>, E, R>,
        ({ from }) =>
          countLook(key.read, from === FRESH_FROM.JOINED ? LOOK_KIND.SHARED : LOOK_KIND.OWN),
      ).pipe(Effect.map(({ value }) => value)),
    (sharing) =>
      Effect.sync(() => {
        sharing.refs -= 1;

        if (sharing.refs === 0) MutableHashMap.remove(sharings, key);
      }),
  );
}
