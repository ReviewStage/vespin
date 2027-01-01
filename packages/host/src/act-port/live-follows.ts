import type { ContractedRouter } from "@orpc/server";
import { Effect, Queue, type Scope, Stream } from "effect";
import type { AnyHostAct, AnyLiveFollow, FollowKey, LiveReadEvent } from "../contract/index.js";
import { isLiveFollow } from "../contract/index.js";
import type { HostActTable, LiveFollowHandler } from "../host-acts.js";
import type { HeldKeyRead } from "../live-collection.js";
import { type ActPortContext, builderOf } from "./base.js";

function streamed<A>(iterable: AsyncIterable<A>): AsyncIteratorObject<A, undefined, unknown> {
  const iterator = iterable[Symbol.asyncIterator]();

  const ended = async (): Promise<IteratorReturnResult<undefined>> => {
    await iterator.return?.();

    return { done: true, value: undefined };
  };

  const self: AsyncIteratorObject<A, undefined, unknown> = {
    next: async () => {
      const read = await iterator.next();

      return read.done === true ? { done: true, value: undefined } : read;
    },
    return: ended,
    [Symbol.asyncIterator]: () => self,
    [Symbol.asyncDispose]: async () => {
      await ended();
    },
  };

  return self;
}

function followed(
  hold: Effect.Effect<void, never, Scope.Scope>,
  live: HeldKeyRead | undefined,
): Stream.Stream<LiveReadEvent> {
  if (live === undefined) return Stream.callback(() => hold);

  return Stream.callback(
    (events) => {
      const tell = () => {
        Queue.offerUnsafe(events, { slice: live.slice, read: live.read });
      };

      const listening = Effect.acquireRelease(
        Effect.sync(() => live.subscribe(tell)),
        (unsubscribe) => Effect.sync(unsubscribe),
      );

      return Effect.andThen(Effect.tap(listening, Effect.sync(tell)), hold);
    },
    { bufferSize: 1, strategy: "sliding" },
  );
}

type FollowProcedures<
  Acts extends Readonly<Record<string, AnyHostAct | AnyLiveFollow>>,
  Names extends keyof Acts,
> = ContractedRouter<
  {
    readonly [Name in Names as Acts[Name] extends AnyLiveFollow
      ? Acts[Name]["kind"]
      : never]: Acts[Name] extends AnyLiveFollow ? Acts[Name]["procedure"] : never;
  } & {
    readonly [Name in Names as Acts[Name] extends AnyLiveFollow
      ? NonNullable<Acts[Name]["retryKind"]>
      : never]: Acts[Name] extends AnyLiveFollow
      ? NonNullable<Acts[Name]["retryProcedure"]>
      : never;
  },
  ActPortContext
>;

export function liveFollowProcedures<
  const Acts extends Readonly<Record<string, AnyHostAct | AnyLiveFollow>>,
  const Handlers extends Partial<HostActTable<Acts>>,
>(acts: Acts, handlers: Handlers): FollowProcedures<Acts, keyof Handlers & keyof Acts> {
  const procedures = new Map<string, unknown>();

  for (const [name, handler] of Object.entries(handlers)) {
    const follow = acts[name];

    if (follow === undefined || handler === undefined || !isLiveFollow(follow)) continue;
    // SAFETY: a follow's handler is its read's, by `HostActTable`'s mapping.
    const read = handler as LiveFollowHandler<typeof follow>;
    procedures.set(
      follow.kind,
      builderOf(follow.kind).effect(function* ({ input }) {
        // SAFETY: the port read `input` with the follow's own key schema before this body runs.
        const key = input as FollowKey<typeof follow>;

        return streamed(
          yield* Stream.toAsyncIterableEffect(followed(read.hold(key), read.live?.(key))),
        );
      }),
    );
    const { retryKind } = follow;
    const { retry } = read;

    if (retryKind === undefined || retry === undefined) continue;
    procedures.set(
      retryKind,
      builderOf(retryKind).effect(function* ({ input }) {
        // SAFETY: as the hold's, the key was read with the follow's own schema.
        yield* retry(input as FollowKey<typeof follow>);
      }),
    );
  }

  // SAFETY: the loop above built each handed follow's two procedures under their own kinds.
  return Object.fromEntries(procedures) as FollowProcedures<Acts, keyof Handlers & keyof Acts>;
}
