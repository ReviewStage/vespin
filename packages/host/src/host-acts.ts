import type { FailureFacts } from "@repo/features/failure-facts";
import type { LiveRead } from "@repo/features/live-wire";
import { GATEWAY_EVENT } from "@repo/gateway";
import type { ACT, DeclaredHandler } from "@repo/sync";
import { Context, Data, type Effect, type Scope } from "effect";
import type { HostReadSlice, LiveReadSlices } from "./app-state.js";
import type {
  ActInput,
  ActOutput,
  AnyHostAct,
  AnyHostActDeclaration,
  AnyLiveFollow,
  AnyLiveFollowDeclaration,
  FollowKey,
  HOST_ACTS,
} from "./contract/index.js";
import type { HostKernel } from "./host-kernel.js";
import type { HeldKeyRead, KeptRead } from "./live-collection.js";

export class ActRefused extends Data.TaggedError("ActRefused")<{
  readonly sentence?: string;
  readonly cause?: FailureFacts;
}> {}

export const ActReporter = Context.Reference<string | undefined>("@repo/host/ActReporter", {
  defaultValue: () => undefined,
});

export type ActHandler<Declaration extends AnyHostActDeclaration> = (
  input: ActInput<Declaration>,
) => Effect.Effect<ActOutput<Declaration>, unknown>;

export interface KeptNow extends KeptRead {
  readonly slice?: LiveRead & HostReadSlice;
}

export type LiveFollowHandler<Follow extends AnyLiveFollowDeclaration> = {
  readonly hold: (key: FollowKey<Follow>) => Effect.Effect<void, never, Scope.Scope>;
  readonly now?: (key: FollowKey<Follow>) => KeptNow;
  readonly live?: (key: FollowKey<Follow>) => HeldKeyRead | undefined;
} & ([NonNullable<Follow["retryName"]>] extends [never]
  ? { readonly retry?: never }
  : {
      readonly retry: (key: FollowKey<Follow>) => Effect.Effect<void>;
    });

type HandlerOf<Act> = Act extends AnyLiveFollow
  ? LiveFollowHandler<Act>
  : Act extends AnyHostAct
    ? Act["door"] extends typeof ACT.ROW_WRITE
      ? DeclaredHandler<ActHandler<Act>>
      : ActHandler<Act>
    : never;

export type HostActTable<
  Acts extends Readonly<Record<string, AnyHostAct | AnyLiveFollow>> = typeof HOST_ACTS,
> = {
  readonly [Name in keyof Acts]: HandlerOf<Acts[Name]>;
};

export function liveTold<Follow extends AnyLiveFollowDeclaration>(
  emit: HostKernel["emit"],
  follow: Follow,
): (held: LiveReadSlices[Follow["slice"]]) => void;
export function liveTold<
  Follow extends AnyLiveFollowDeclaration,
  Slice extends Follow["told"][number],
>(emit: HostKernel["emit"], follow: Follow, slice: Slice): (held: LiveReadSlices[Slice]) => void;
export function liveTold(
  emit: HostKernel["emit"],
  follow: AnyLiveFollowDeclaration,
  slice: AnyLiveFollowDeclaration["slice"] = follow.slice,
): (held: LiveReadSlices[AnyLiveFollowDeclaration["slice"]]) => void {
  return (held) => emit(GATEWAY_EVENT.LIVE_READ_CHANGED, { read: slice, held });
}
