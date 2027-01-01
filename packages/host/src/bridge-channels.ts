export const WINDOW_LINE = "app:window-line";

export const BRIDGE_CHANNEL = {
  requestAppState: { kind: "invoke", channel: WINDOW_LINE },
  notifyReady: { kind: "send", channel: "app:renderer-ready" },
  pageTaskList: { kind: "send", channel: WINDOW_LINE },
  wantTaskListRows: { kind: "send", channel: WINDOW_LINE },
  reportOnline: { kind: "send", channel: "app:network-online" },
  grantDroppedFiles: { kind: "send", channel: "app:dropped-files-grant" },
  readDroppedFile: { kind: "invoke", channel: "app:dropped-file-read" },
  reportInvoke: { kind: "send", channel: "app:invoke-timed" },
} as const;

export type BridgeMethod = keyof typeof BRIDGE_CHANNEL;

export type WindowLineMethod = {
  [Method in BridgeMethod]: (typeof BRIDGE_CHANNEL)[Method]["channel"] extends typeof WINDOW_LINE
    ? Method
    : never;
}[BridgeMethod];

export type InvokeChannel = Exclude<
  Extract<(typeof BRIDGE_CHANNEL)[BridgeMethod], { readonly kind: "invoke" }>["channel"],
  typeof WINDOW_LINE
>;

export interface InvokeAnswer<Answer> {
  readonly answer: Answer;
  readonly workMs: number;
}

export const PRELOAD_OWN_METHODS = [
  "reportOnline",
  "grantDroppedFiles",
  "readDroppedFile",
  "reportInvoke",
] as const satisfies readonly BridgeMethod[];

export interface WindowPortsMessage<Port, Source> {
  readonly data: unknown;
  readonly source: Source | null;
  readonly ports: readonly Port[];
}

export function windowPortsForwarder<Port, Source>(
  self: Source,
  forward: (ports: readonly Port[]) => void,
): (message: WindowPortsMessage<Port, Source>) => void {
  let forwarded = false;

  return ({ source, data, ports }) => {
    if (forwarded || source !== self || data !== WINDOW_LINE || ports.length === 0) return;
    forwarded = true;
    forward(ports);
  };
}
