import type { AnyProcedure, ContractedRouter } from "@orpc/server";
import { Stream } from "effect";
import type { AnyHostAct, AnyLiveFollow, FollowKey } from "../contract/index.js";
import { isLiveFollow } from "../contract/index.js";
import type { HostActTable, LiveFollowHandler } from "../host-acts.js";
import { type ActPortContext, actPort } from "./base.js";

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

interface FollowProcedureBuilder {
  effect(
    body: (options: { readonly input: unknown }) => Generator<unknown, unknown, never>,
  ): AnyProcedure;
}

function builderOf(kind: string): FollowProcedureBuilder {
  // SAFETY: a declared follow's kinds key its own procedures in the contract `actPort` implements.
  return actPort[kind as keyof typeof actPort] as FollowProcedureBuilder;
}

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
          yield* Stream.toAsyncIterableEffect(Stream.callback<never>(() => read.hold(key))),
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
