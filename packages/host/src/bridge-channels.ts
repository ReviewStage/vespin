export const BRIDGE_CHANNEL = {
  requestAppState: { kind: "invoke", channel: "app:state-request" },
  notifyReady: { kind: "send", channel: "app:renderer-ready" },
  pageTaskList: { kind: "send", channel: "app:task-list-page" },
  wantTaskListRows: { kind: "send", channel: "app:task-list-rows" },
  reportOnline: { kind: "send", channel: "app:network-online" },
  grantDroppedFiles: { kind: "send", channel: "app:dropped-files-grant" },
  readDroppedFile: { kind: "invoke", channel: "app:dropped-file-read" },
} as const;

export type BridgeMethod = keyof typeof BRIDGE_CHANNEL;

export const PRELOAD_OWN_METHODS = [
  "reportOnline",
  "grantDroppedFiles",
  "readDroppedFile",
] as const satisfies readonly BridgeMethod[];

export const ACT_PORT = {
  REQUEST: "app:act-port",
  CHANNEL: "app:act-port",
} as const;

export interface ActPortMessage<Port, Source> {
  readonly data: unknown;
  readonly source: Source | null;
  readonly ports: readonly Port[];
}

export function actPortForwarder<Port, Source>(
  self: Source,
  forward: (port: Port) => void,
  request: string = ACT_PORT.REQUEST,
): (message: ActPortMessage<Port, Source>) => void {
  let forwarded = false;

  return (message) => {
    if (forwarded || message.source !== self || message.data !== request) return;
    const [port] = message.ports;

    if (port === undefined) return;
    forwarded = true;
    forward(port);
  };
}
