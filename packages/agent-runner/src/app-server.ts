import { Duration, Effect, Option, Schema } from "effect";
import type { ClientRequest, ServerNotification } from "./codex-protocol/index.js";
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

const OPENING_METHODS: ReadonlySet<string> = new Set([
  "initialize",
  "thread/start",
  "thread/resume",
]);

const itemParamsSchema = Schema.Struct({
  threadId: Schema.String,
  item: Schema.Struct({ type: Schema.String, id: Schema.String }),
});

const turnParamsSchema = Schema.Struct({
  threadId: Schema.String,
  turn: Schema.Struct({ id: Schema.String, status: Schema.String }),
});

const READ_PARAMS: ReadonlyMap<string, Schema.Top> = new Map<
  ServerNotification["method"],
  Schema.Top
>([
  ["item/started", itemParamsSchema],
  ["item/completed", itemParamsSchema],
  ["turn/started", turnParamsSchema],
  ["turn/completed", turnParamsSchema],
  ["thread/goal/cleared", Schema.Struct({ threadId: Schema.String })],
  [
    "thread/goal/updated",
    Schema.Struct({
      threadId: Schema.String,
      goal: Schema.Struct({ objective: Schema.String, status: Schema.String }),
    }),
  ],
  [
    "item/autoApprovalReview/completed",
    Schema.Struct({
      targetItemId: Schema.optionalKey(Schema.NullOr(Schema.String)),
      review: Schema.Struct({
        status: Schema.String,
        rationale: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    }),
  ],
]);

const isNotification = Schema.is(
  Schema.Struct({ method: Schema.String, params: Schema.optionalKey(Schema.Json) }),
);

const codexNotificationSchema = Schema.declare((value): value is CodexNotification => {
  if (!isNotification(value)) return false;
  const params = READ_PARAMS.get(value.method);

  return params === undefined || Schema.is(params)(value.params);
});

const decodeNotification = Schema.decodeUnknownOption(codexNotificationSchema);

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
    onNotification: (method, message) =>
      Option.match(decodeNotification(message), {
        onNone: () =>
          Effect.logWarning(`agent-runner: skipped app-server's ${method} notification`),
        onSome: listener.onNotification,
      }),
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
