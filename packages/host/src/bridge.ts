import type { UnparsedWireValue } from "@repo/wire";
import { wireResult as result, type WireGuard } from "@repo/wire/wire-guard";
import { Array as Arr, Predicate, Schema } from "effect";
import {
  type AppStateRead,
  isAppStateSnapshot,
  type TaskListRowsWanted,
  taskListRowsWantedSchema,
} from "./app-state.js";
import {
  BRIDGE_CHANNEL,
  type BridgeMethod,
  type InvokeChannel,
  type PRELOAD_OWN_METHODS,
  type WindowLineMethod,
} from "./bridge-channels.js";
import type { PUSH_METHOD, PushMethod, PushPayload } from "./contract/pushes.js";
import { DROPPED_FILES_MOST, isDroppedFileBytes } from "./dropped-files.js";

type BridgeArguments = readonly unknown[];

type BridgeKind = "invoke" | "send";

type BridgeEntry<
  Kind extends BridgeKind,
  Channel extends string,
  Arguments extends BridgeArguments,
  Result,
> = {
  readonly kind: Kind;
  readonly channel: Channel;
  readonly args: WireGuard<Arguments>;
  readonly result?: WireGuard<Result>;
};

function entry<
  const Kind extends BridgeKind,
  const Channel extends string,
  Arguments extends BridgeArguments,
  Result,
>(
  definition: BridgeEntry<Kind, Channel, Arguments, Result>,
): BridgeEntry<Kind, Channel, Arguments, Result> {
  return definition;
}

function args<Arguments extends BridgeArguments>(
  guard: (values: readonly UnparsedWireValue[]) => boolean,
): WireGuard<Arguments> {
  return (value) => {
    if (!Arr.isArray(value)) return false;

    // SAFETY: Arr.isArray established the structured-clone argument envelope; the field guards parse every member.
    return guard(value as UnparsedWireValue[]);
  };
}

const noArgs = args<[]>((values) => values.length === 0);

function isDroppedPaths(value: UnparsedWireValue): boolean {
  return (
    Arr.isArray(value) &&
    value.length <= DROPPED_FILES_MOST &&
    value.every((each) => Predicate.isString(each) && each !== "")
  );
}

const droppedFileArgs = args<[file: string]>(
  (values) => values.length === 1 && Predicate.isString(values[0]) && values[0] !== "",
);

const isDuration = Schema.is(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)));

const isRowsWanted = Schema.is(taskListRowsWantedSchema);

const isAsk = Schema.is(Schema.Int.check(Schema.isGreaterThan(0)));

const readsAppState = result<AppStateRead>(isAppStateSnapshot);

export const BRIDGE = {
  requestAppState: entry({
    ...BRIDGE_CHANNEL.requestAppState,
    args: noArgs,
    result: readsAppState,
  }),
  notifyReady: entry({ ...BRIDGE_CHANNEL.notifyReady, args: noArgs }),
  pageTaskList: entry({
    ...BRIDGE_CHANNEL.pageTaskList,
    args: args<[ask: number]>((v) => v.length === 1 && isAsk(v[0])),
  }),
  wantTaskListRows: entry({
    ...BRIDGE_CHANNEL.wantTaskListRows,
    args: args<[ask: number, wanted: TaskListRowsWanted]>(
      (v) => v.length === 2 && isAsk(v[0]) && isRowsWanted(v[1]),
    ),
  }),
  reportOnline: entry({
    ...BRIDGE_CHANNEL.reportOnline,
    args: args<[online: boolean]>((v) => v.length === 1 && Predicate.isBoolean(v[0])),
  }),
  grantDroppedFiles: entry({
    ...BRIDGE_CHANNEL.grantDroppedFiles,
    args: args<[files: readonly string[]]>((v) => v.length === 1 && isDroppedPaths(v[0])),
  }),
  readDroppedFile: entry({
    ...BRIDGE_CHANNEL.readDroppedFile,
    args: droppedFileArgs,
    result: result<Uint8Array | undefined>(isDroppedFileBytes),
  }),
  reportInvoke: entry({
    ...BRIDGE_CHANNEL.reportInvoke,
    args: args<[channel: InvokeChannel, roundTripMs: number, workMs: number]>(
      (v) =>
        v.length === 3 &&
        v[0] === BRIDGE_CHANNEL.readDroppedFile.channel &&
        isDuration(v[1]) &&
        isDuration(v[2]),
    ),
  }),
} as const;

export type Bridge = typeof BRIDGE;

type PreloadOwnMethod = (typeof PRELOAD_OWN_METHODS)[number];

type ArgumentsOf<Entry> = Entry extends { args: WireGuard<infer Arguments> } ? Arguments : never;

type ResultOf<Entry> = Entry extends { result?: WireGuard<infer Result> } ? Result : undefined;

export type BridgeArgumentsFor<Method extends BridgeMethod> = ArgumentsOf<Bridge[Method]>;

export type BridgeResultFor<Method extends BridgeMethod> = ResultOf<Bridge[Method]>;

type DerivedAppBridge = {
  [Method in BridgeMethod]: Bridge[Method]["kind"] extends "invoke"
    ? (...args: ArgumentsOf<Bridge[Method]>) => Promise<ResultOf<Bridge[Method]>>
    : (...args: ArgumentsOf<Bridge[Method]>) => void;
};

export type PreloadBridge = Omit<DerivedAppBridge, PreloadOwnMethod>;

type InvokeMethod = {
  [Method in keyof PreloadBridge]: Bridge[Method]["kind"] extends "invoke" ? Method : never;
}[keyof PreloadBridge];

export type UncheckedBridge = Omit<PreloadBridge, InvokeMethod> & {
  readonly [Method in InvokeMethod]: (
    ...args: ArgumentsOf<Bridge[Method]>
  ) => Promise<UnparsedWireValue | ResultOf<Bridge[Method]>>;
};

export type MainBridge = Omit<UncheckedBridge, WindowLineMethod>;

export function checkedBridge(bridge: UncheckedBridge): PreloadBridge {
  return {
    ...bridge,
    requestAppState: async () => {
      const value: unknown = await bridge.requestAppState();

      if (!readsAppState(value)) throw new Error("Invalid bridge response");

      // SAFETY: the result guard above read the whole value as an AppStateRead.
      return value as AppStateRead;
    },
  };
}

export type PushPayloadFor<Method extends PushMethod> = PushPayload<(typeof PUSH_METHOD)[Method]>;

export type PushListeners = {
  readonly [Method in PushMethod]: (
    callback: (payload: PushPayloadFor<Method>) => void,
  ) => () => void;
};

export type AppBridge = PreloadBridge & PushListeners;
