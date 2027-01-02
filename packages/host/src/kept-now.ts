import { Context, Effect, Exit, Scheduler } from "effect";
import type { AppStateSnapshot, LiveReadSlices } from "./app-state.js";
import {
  type AnyLiveFollow,
  type FollowKey,
  HOST_ACTS,
  type HostFollow,
  isLiveFollow,
  type LiveFollowKind,
} from "./contract/index.js";
import type { HostActTable, KeptNow } from "./host-acts.js";
import { readAt, type SliceLevel, withKeyLaid } from "./live-collection.js";

export type KeptFollow = {
  [Kind in LiveFollowKind]: {
    readonly kind: Kind;
    readonly key: FollowKey<Extract<HostFollow, { readonly kind: Kind }>>;
  };
}[LiveFollowKind];

export type KeptNowRead = (
  state: AppStateSnapshot,
  follows: readonly KeptFollow[],
) => AppStateSnapshot;

export function keptNowOf(acts: HostActTable, services: Context.Context<never>): KeptNowRead {
  const runFork = Effect.runForkWith(Context.add(services, Scheduler.PreventSchedulerYield, true));

  const reads = new Map<
    string,
    { readonly slice: AnyLiveFollow["slice"]; readonly now: (key: never) => KeptNow }
  >();

  for (const [name, act] of Object.entries(HOST_ACTS)) {
    if (!isLiveFollow(act)) continue;
    // SAFETY: the table holds each follow's handler under the follow's own name, by `HostActTable`'s mapping.
    const { now } = acts[name as keyof HostActTable] as { now?: (key: never) => KeptNow };

    if (now !== undefined) reads.set(act.kind, { slice: act.slice, now });
  }

  const settledNow = <Rows>(rows: Effect.Effect<Rows | undefined>): Rows | undefined => {
    const fiber = runFork(rows);
    const exit = fiber.pollUnsafe();

    if (exit === undefined) {
      fiber.interruptUnsafe();

      return undefined;
    }

    return Exit.isSuccess(exit) ? exit.value : undefined;
  };

  return (state, follows) => {
    const laid: AppStateSnapshot & Partial<LiveReadSlices> = { ...state };

    for (const { kind, key } of follows) {
      const read = reads.get(kind);

      if (read === undefined) continue;
      // SAFETY: a follow is asked with its own key, by `KeptFollow`'s mapping.
      const { path, rows, slice = read.slice } = read.now(key as never);
      // SAFETY: a follow whose read answers `now` is laid under keys, so its slice is a level of them.
      const keyed = (laid[slice] ?? {}) as SliceLevel;

      if (readAt(keyed, path) !== undefined) continue;
      const kept = settledNow(rows);

      if (kept !== undefined) {
        Object.assign(laid, { [slice]: withKeyLaid(keyed, path, { rows: kept, kept: true }) });
      }
    }

    return laid;
  };
}
