import type { WireValue } from "@repo/wire";
import { Effect, Schema } from "effect";

export const GATEWAY_METHOD = {
  SHUTDOWN: "gateway.shutdown",
  TASKS_RESYNC: "tasks.resync",
  TASKS_REGAINED: "tasks.regained",
  TASKS_PAGE: "tasks.page",
  WORKSPACES_REFRESH: "workspaces.refresh",
  AGENTS_ACCOUNT_INBOX_FOLLOW: "agents.accountInboxFollow",
  AGENTS_ACCOUNT_INBOX_UNFOLLOW: "agents.accountInboxUnfollow",
  AGENTS_MANAGER_THREADS_HOLD: "agents.managerThreadsHold",
  AGENTS_MANAGER_THREADS_UNHOLD: "agents.managerThreadsUnhold",
  ACCOUNT_LATER_HOLD: "account.laterHold",
  ACCOUNT_LATER_UNHOLD: "account.laterUnhold",
  TERMINALS_LIST: "terminals.list",
  TERMINALS_CREATE: "terminals.create",
  TERMINALS_RENAME: "terminals.rename",
  TERMINALS_KILL: "terminals.kill",
  TERMINALS_RESUME: "terminals.resume",
  TERMINALS_CONNECT: "terminals.connect",
  TERMINALS_INPUT: "terminals.input",
  TERMINALS_RESIZE: "terminals.resize",
  TERMINALS_ACK: "terminals.ack",
  TERMINALS_DISCONNECT: "terminals.disconnect",
  TERMINALS_WAKE: "terminals.wake",
  BROWSER_LIVE_CONNECT: "browserLive.connect",
  BROWSER_LIVE_SEND: "browserLive.send",
  BROWSER_LIVE_DISCONNECT: "browserLive.disconnect",
  MIRRORS_ENSURE: "mirrors.ensure",
  CLIENT_BOOTSTRAP: "client.bootstrap",
  SETTINGS_SNAPSHOT: "settings.snapshot",
  ACCOUNT_SNAPSHOT: "account.snapshot",
  ANALYTICS_RECORD: "analytics.record",
} as const;

export type GatewayMethod = (typeof GATEWAY_METHOD)[keyof typeof GATEWAY_METHOD];

export const GATEWAY_ERROR = {
  UNKNOWN_METHOD: "unknown_method",
  INVALID_PARAMS: "invalid_params",
  NOT_FOUND: "not_found",
  REFUSED: "refused",
  NODE_UNAVAILABLE: "node_unavailable",
  UNKNOWN_CAPABILITY: "unknown_capability",
  INTERNAL: "internal",
} as const;

export type GatewayErrorCode = (typeof GATEWAY_ERROR)[keyof typeof GATEWAY_ERROR];

export interface GatewayError {
  readonly code: GatewayErrorCode;
  readonly message: string;
}

function refusalCode<Code extends GatewayErrorCode>(code: Code) {
  return Schema.Literal(code).pipe(Schema.withConstructorDefault(Effect.succeed(code)));
}

export class UnknownMethodRefusal extends Schema.TaggedError<UnknownMethodRefusal>()(
  "UnknownMethodRefusal",
  { code: refusalCode(GATEWAY_ERROR.UNKNOWN_METHOD), message: Schema.String },
) {}

export class InvalidParamsRefusal extends Schema.TaggedError<InvalidParamsRefusal>()(
  "InvalidParamsRefusal",
  { code: refusalCode(GATEWAY_ERROR.INVALID_PARAMS), message: Schema.String },
) {}

export class NotFoundRefusal extends Schema.TaggedError<NotFoundRefusal>()("NotFoundRefusal", {
  code: refusalCode(GATEWAY_ERROR.NOT_FOUND),
  message: Schema.String,
}) {}

export class RefusedRefusal extends Schema.TaggedError<RefusedRefusal>()("RefusedRefusal", {
  code: refusalCode(GATEWAY_ERROR.REFUSED),
  message: Schema.String,
}) {}

export class NodeUnavailableRefusal extends Schema.TaggedError<NodeUnavailableRefusal>()(
  "NodeUnavailableRefusal",
  { code: refusalCode(GATEWAY_ERROR.NODE_UNAVAILABLE), message: Schema.String },
) {}

export class UnknownCapabilityRefusal extends Schema.TaggedError<UnknownCapabilityRefusal>()(
  "UnknownCapabilityRefusal",
  { code: refusalCode(GATEWAY_ERROR.UNKNOWN_CAPABILITY), message: Schema.String },
) {}

export class InternalRefusal extends Schema.TaggedError<InternalRefusal>()("InternalRefusal", {
  code: refusalCode(GATEWAY_ERROR.INTERNAL),
  message: Schema.String,
}) {}

export type GatewayRefusal =
  | UnknownMethodRefusal
  | InvalidParamsRefusal
  | NotFoundRefusal
  | RefusedRefusal
  | NodeUnavailableRefusal
  | UnknownCapabilityRefusal
  | InternalRefusal;

export const GATEWAY_EVENT = {
  NODE_CHANGED: "node.changed",
  SETTINGS_CHANGED: "settings.changed",
  ACCOUNT_CHANGED: "account.changed",
  ACCOUNT_ACCESS_CHANGED: "accountAccess.changed",
  SESSION_REPLAY_CHANGED: "sessionReplay.changed",
  TASKS_CHANGED: "tasks.changed",
  TERMINAL_OUTPUT: "terminal.output",
  TERMINAL_STATE: "terminal.state",
  BROWSER_LIVE_MESSAGE: "browserLive.message",
  BROWSER_LIVE_CLOSED: "browserLive.closed",
  WORKSPACE_PHOTOS_CHANGED: "workspacePhotos.changed",
  LIVE_READ_CHANGED: "liveRead.changed",
  ACCOUNT_INBOX_CHANGED: "accountInbox.changed",
  INBOX_ITEMS_CHANGED: "inboxItems.changed",
  INBOX_OLDER_CHANGED: "inboxOlder.changed",
  INBOX_FOUND_CHANGED: "inboxFound.changed",
  INBOX_STARTS_CHANGED: "inboxStarts.changed",
  INBOX_WORDS_MOVED: "inboxWords.moved",
  ACCOUNT_PREFERENCES_CHANGED: "accountPreferences.changed",
  THIS_MAC_HOST_CHANGED: "thisMacHost.changed",
  PORT_FORWARDS_CHANGED: "portForwards.changed",
  MIRRORS_CHANGED: "mirrors.changed",
  OFFLINE_REFUSED_CHANGED: "offlineRefused.changed",
  SYNC_APPLIED_CHANGED: "syncApplied.changed",
  MACHINE_COMMAND_ASKS_CHANGED: "macCommandAsks.changed",
  MACHINE_COMMAND_DEVICE_CHANGED: "macCommandDevice.changed",
} as const;

export type GatewayEventKind = (typeof GATEWAY_EVENT)[keyof typeof GATEWAY_EVENT];

export const GATEWAY_CLIENT_ROLE = {
  OPERATOR: "operator",
  NODE: "node",
} as const;

export type GatewayClientRole = (typeof GATEWAY_CLIENT_ROLE)[keyof typeof GATEWAY_CLIENT_ROLE];

export interface GatewayClientIdentity {
  clientId: string;
  role: GatewayClientRole;
}

export const NODE_CAPABILITY_STATUS = {
  OK: "ok",
  UNAVAILABLE: "unavailable",
  FAILED: "failed",
  UNKNOWN: "unknown",
} as const;

export type NodeCapabilityResult =
  | { readonly status: typeof NODE_CAPABILITY_STATUS.OK; readonly value: WireValue | undefined }
  | {
      readonly status:
        | typeof NODE_CAPABILITY_STATUS.UNAVAILABLE
        | typeof NODE_CAPABILITY_STATUS.FAILED
        | typeof NODE_CAPABILITY_STATUS.UNKNOWN;
      readonly capability: string;
      readonly reason: string;
    };
