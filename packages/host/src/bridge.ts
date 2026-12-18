import {
  isProductSurfaceEventName,
  type ProductEventPropertiesFor,
  type ProductSurfaceEventName,
  productEventFromWire,
} from "@repo/features/analytics";
import type { UnparsedWireValue } from "@repo/wire";
import { wireResult as result, type WireGuard } from "@repo/wire/wire-guard";
import { Array as Arr, Predicate, Schema } from "effect";
import {
  type AppStateRead,
  isAppStateSnapshot,
  type TaskListRowsWanted,
  taskListRowsWantedSchema,
} from "./app-state.js";
import type { PUSH_METHOD, PushMethod, PushPayload } from "./contract/pushes.js";
import {
  type DroppedFileLook,
  isDroppedFileBytes,
  isDroppedFileLook,
  isDroppedPaths,
} from "./dropped-files.js";

export { ACT_PORT, actPortForwarder } from "./contract/kinds.js";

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

const droppedFileArgs = args<[file: string]>(
  (values) => values.length === 1 && Predicate.isString(values[0]) && values[0] !== "",
);

const GUARD_EVENT_AT = 0;

const isRowsWanted = Schema.is(taskListRowsWantedSchema);

const isAsk = Schema.is(Schema.Int.check(Schema.isGreaterThan(0)));

type SurfaceEventArguments = {
  [Name in ProductSurfaceEventName]: [name: Name, properties: ProductEventPropertiesFor<Name>];
}[ProductSurfaceEventName];

export const BRIDGE = {
  requestAppState: entry({
    kind: "invoke",
    channel: "app:state-request",
    args: noArgs,
    result: result<AppStateRead>(isAppStateSnapshot),
  }),
  notifyReady: entry({ kind: "send", channel: "app:renderer-ready", args: noArgs }),
  pageTaskList: entry({
    kind: "send",
    channel: "app:task-list-page",
    args: args<[ask: number]>((v) => v.length === 1 && isAsk(v[0])),
  }),
  wantTaskListRows: entry({
    kind: "send",
    channel: "app:task-list-rows",
    args: args<[ask: number, wanted: TaskListRowsWanted]>(
      (v) => v.length === 2 && isAsk(v[0]) && isRowsWanted(v[1]),
    ),
  }),
  reportOnline: entry({
    kind: "send",
    channel: "app:network-online",
    args: args<[online: boolean]>((v) => v.length === 1 && Predicate.isBoolean(v[0])),
  }),
  recordSurfaceEvent: entry({
    kind: "send",
    channel: "app:record-surface-event",
    args: args<SurfaceEventArguments>(
      (v) =>
        v.length === 2 &&
        isProductSurfaceEventName(v[0]) &&
        productEventFromWire({ name: v[0], at: GUARD_EVENT_AT, properties: v[1] ?? {} }) !==
          undefined,
    ),
  }),
  grantDroppedFiles: entry({
    kind: "send",
    channel: "app:dropped-files-grant",
    args: args<[files: readonly string[]]>((v) => v.length === 1 && isDroppedPaths(v[0])),
  }),
  lookDroppedFile: entry({
    kind: "invoke",
    channel: "app:dropped-file-look",
    args: droppedFileArgs,
    result: result<DroppedFileLook>(isDroppedFileLook),
  }),
  readDroppedFile: entry({
    kind: "invoke",
    channel: "app:dropped-file-read",
    args: droppedFileArgs,
    result: result<Uint8Array | undefined>(isDroppedFileBytes),
  }),
} as const;

export type Bridge = typeof BRIDGE;

export type BridgeMethod = keyof Bridge;

export const PRELOAD_OWN_METHODS = [
  "reportOnline",
  "grantDroppedFiles",
  "lookDroppedFile",
  "readDroppedFile",
] as const satisfies readonly BridgeMethod[];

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

export type PreloadBridge = Omit<DerivedAppBridge, "recordSurfaceEvent" | PreloadOwnMethod> & {
  recordSurfaceEvent<Name extends ProductSurfaceEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
  ): void;
};

export type PushPayloadFor<Method extends PushMethod> = PushPayload<(typeof PUSH_METHOD)[Method]>;

export type PushListeners = {
  readonly [Method in PushMethod]: (
    callback: (payload: PushPayloadFor<Method>) => void,
  ) => () => void;
};

export type AppBridge = PreloadBridge & PushListeners;

export function bridgeEntries(): ReadonlyArray<[BridgeMethod, Bridge[BridgeMethod]]> {
  // SAFETY: Object.entries only erases the literal keys already declared by BRIDGE.
  return Object.entries(BRIDGE) as Array<[BridgeMethod, Bridge[BridgeMethod]]>;
}
