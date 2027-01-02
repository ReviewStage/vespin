import { Context } from "effect";
import type { AppHostReads, HostReadKeyPath } from "./app-state.js";
import type { HeldKeys, SliceKeyed } from "./live-collection.js";

export type LiveReadHandle<Slice extends SliceKeyed> = HeldKeys<
  HostReadKeyPath<Slice>,
  AppHostReads[Slice]
>;

export interface LiveReadHub {
  readonly of: <Slice extends SliceKeyed>(slice: Slice) => LiveReadHandle<Slice> | undefined;
}

export type LiveReadGather = <Slice extends SliceKeyed>(
  slice: Slice,
  handle: LiveReadHandle<Slice>,
) => void;

export const LiveReadGathering = Context.Reference<LiveReadGather>("@repo/host/LiveReadGathering", {
  defaultValue: () => () => undefined,
});

export interface GatheredLiveReads {
  readonly hub: LiveReadHub;
  readonly gather: LiveReadGather;
}

export function liveReadHub(): GatheredLiveReads {
  const handles = new Map<SliceKeyed, unknown>();

  return {
    hub: {
      of: <Slice extends SliceKeyed>(slice: Slice) =>
        // SAFETY: `gather` sets each slice's own handle under its name, which its signature pairs.
        handles.get(slice) as LiveReadHandle<Slice> | undefined,
    },
    gather: (slice, handle) => {
      if (!handles.has(slice)) handles.set(slice, handle);
    },
  };
}
