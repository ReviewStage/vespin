import { Duration, Effect, type Schema } from "effect";
import type { ClientRequest } from "./codex-protocol/index.js";
import {
  type JsonRpcCommand,
  type JsonRpcError,
  type JsonRpcRequest,
  type JsonRpcRequestFailed,
  spawnJsonRpc,
} from "./json-rpc.js";
import type { CodexNotification } from "./protocol.js";

const APP_SERVER = { name: "app-server", versioned: false } as const;

const REQUEST_TIMEOUT = {
  OPEN: Duration.minutes(2),
  DEFAULT: Duration.seconds(30),
} as const;

const OPENING_METHODS: ReadonlySet<string> = new Set(["thread/start", "thread/resume"]);

export type RequestMethod = ClientRequest["method"];

export type RequestParams<M extends RequestMethod> = Extract<
  ClientRequest,
  { method: M }
>["params"];

export interface AppServer {
  readonly request: <M extends RequestMethod>(
    method: M,
    params: RequestParams<M>,
  ) => Effect.Effect<Schema.Json, JsonRpcError>;
  readonly notify: (method: string) => Effect.Effect<void>;
}

export interface AppServerListener {
  readonly onNotification: (notification: CodexNotification) => Effect.Effect<void>;
  readonly onRequest?: (
    request: JsonRpcRequest,
  ) => Effect.Effect<Schema.Json, JsonRpcRequestFailed> | undefined;
  readonly onExit: (stderrTail: string) => Effect.Effect<void>;
}

export const spawnAppServer = Effect.fn("agent-runner/spawnAppServer")(function* (
  command: JsonRpcCommand,
  listener: AppServerListener,
) {
  const child = yield* spawnJsonRpc<RequestParams<RequestMethod>>(APP_SERVER, command, {
    // SAFETY: a JSON-RPC notification app-server wrote is one of the pinned protocol's `ServerNotification`s.
    onNotification: (_method, message) => listener.onNotification(message as CodexNotification),
    onRequest: (request) => listener.onRequest?.(request),
    onExit: listener.onExit,
  });

  const request = <M extends RequestMethod>(method: M, params: RequestParams<M>) =>
    child.request(
      method,
      params,
      OPENING_METHODS.has(method) ? REQUEST_TIMEOUT.OPEN : REQUEST_TIMEOUT.DEFAULT,
    );

  const notify = (method: string) => child.notify(method);

  return { request, notify } satisfies AppServer;
});
