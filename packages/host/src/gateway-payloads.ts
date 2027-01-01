import { accountSnapshotSchema } from "@repo/credentials/snapshot";
import type { AccountPreferencesLive } from "@repo/features/account-preferences-live";
import {
  AGENT_CALL_FAILURE,
  agentAccountInboxAnswerViewSchema,
  agentChatSendAnswerViewSchema,
} from "@repo/features/agent-view";
import type { AgentAttachment, ListedAgent } from "@repo/features/agent-wire";
import {
  browserLiveClosedEventSchema,
  browserLiveMessageEventSchema,
} from "@repo/features/browser-live-acts";
import { failureFactsSchema } from "@repo/features/failure-facts";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import { type InboxItem, inboxAnswersSchema } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { mirrorStandingsSchema } from "@repo/features/mirror-steps";
import { portForwardingSchema } from "@repo/features/port-forward-acts";
import { SYNC_SWITCHES } from "@repo/features/sync-families";
import type { ListedPullRequest, TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import { listedTasksViewSchema } from "@repo/features/tasks-view";
import { terminalOutputEventSchema, terminalStateEventSchema } from "@repo/features/terminal-view";
import { GATEWAY_EVENT, type GatewayEventKind } from "@repo/gateway";
import { appSettingsSchema } from "@repo/settings/wire";
import { Predicate, Schema } from "effect";
import { QUEUED_MESSAGE_SEND_KIND } from "./app-state.js";
import { machineCommandAsksSchema, machineCommandDeviceSchema } from "./machine-command-ask.js";

function heldRow<Row extends object>() {
  return Schema.declare((value): value is Row => Predicate.isObject(value));
}

function hostReadOf<Rows>(rows: Schema.Schema<Rows>) {
  return Schema.Struct({
    rows: Schema.optionalKey(rows),
    failed: Schema.optionalKey(Schema.Literal(true)),
    cause: Schema.optionalKey(failureFactsSchema),
    kept: Schema.optionalKey(Schema.Literal(true)),
  });
}

const inboxItemsSchema = Schema.Struct({
  task: Schema.Record(Schema.String, Schema.Array(heldRow<InboxItem>())),
  agents: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(heldRow<InboxItem>()))),
});

const inboxReadSchema = Schema.Struct({
  ...hostReadOf(inboxItemsSchema).fields,
  keptHolders: Schema.optionalKey(Schema.Array(heldRow<TaskSummary>())),
  stored: Schema.optionalKey(Schema.Literal(true)),
});

const inboxFoundSchema = hostReadOf(
  Schema.Struct({ query: Schema.String, items: inboxItemsSchema }),
);

const callFailureSchema = Schema.Literals(Object.values(AGENT_CALL_FAILURE));

const inboxStartSchema = Schema.Struct({
  key: Schema.String,
  itemId: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  workspaceId: Schema.String,
  text: Schema.String,
  attachments: Schema.Array(heldRow<AgentAttachment>()),
  at: Schema.Number,
});

const queuedInboxMessageSchema = Schema.Struct({
  kind: Schema.Literal(QUEUED_MESSAGE_SEND_KIND.INBOX_MESSAGE),
  key: Schema.String,
  itemId: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  workspaceId: Schema.optional(Schema.String),
  text: Schema.String,
  attachments: Schema.optional(Schema.Array(heldRow<AgentAttachment>())),
  answers: Schema.optional(inboxAnswersSchema),
  revision: Schema.optional(Schema.Number),
  at: Schema.Number,
});

const queuedChatSendSchema = Schema.Struct({
  kind: Schema.Literal(QUEUED_MESSAGE_SEND_KIND.CHAT_SEND),
  key: Schema.String,
  agentId: Schema.String,
  workspaceId: Schema.optional(Schema.String),
  text: Schema.String,
  threadRoot: Schema.optional(Schema.String),
  broadcast: Schema.optional(Schema.Boolean),
  at: Schema.Number,
});

const refusedFields = {
  ...agentChatSendAnswerViewSchema.members[1].fields,
  failure: callFailureSchema,
  cause: Schema.optional(failureFactsSchema),
};

export const sessionReplayStateSchema = Schema.Struct({
  permitted: Schema.Boolean,
  accountId: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  email: Schema.optionalKey(Schema.String),
});

export const accessSliceSchema = Schema.Struct({
  admin: Schema.Boolean,
  supportAccessUntil: Schema.optionalKey(Schema.Number),
  pending: Schema.optionalKey(Schema.Literal(true)),
});

export const syncFamiliesSchema = Schema.Array(Schema.Literals(SYNC_SWITCHES));

export const GATEWAY_PAYLOAD = {
  [GATEWAY_EVENT.SETTINGS_CHANGED]: Schema.Struct({
    settings: appSettingsSchema,
    reporter: Schema.optionalKey(Schema.String),
  }),
  [GATEWAY_EVENT.ACCOUNT_CHANGED]: accountSnapshotSchema,
  [GATEWAY_EVENT.ACCOUNT_ACCESS_CHANGED]: accessSliceSchema,
  [GATEWAY_EVENT.SESSION_REPLAY_CHANGED]: sessionReplayStateSchema,
  [GATEWAY_EVENT.TASKS_CHANGED]: Schema.Struct({
    ...listedTasksViewSchema.fields,
    tasks: Schema.Array(heldRow<TaskSummary>()),
    taskAgents: Schema.optionalKey(Schema.Array(heldRow<ListedAgent>())),
    taskPullRequests: Schema.optionalKey(Schema.Array(heldRow<TaskPullRequests>())),
    agentPullRequests: Schema.optionalKey(Schema.Array(heldRow<ListedPullRequest>())),
  }),
  [GATEWAY_EVENT.TERMINAL_OUTPUT]: terminalOutputEventSchema,
  [GATEWAY_EVENT.TERMINAL_STATE]: terminalStateEventSchema,
  [GATEWAY_EVENT.BROWSER_LIVE_MESSAGE]: browserLiveMessageEventSchema,
  [GATEWAY_EVENT.BROWSER_LIVE_CLOSED]: browserLiveClosedEventSchema,
  [GATEWAY_EVENT.WORKSPACE_PHOTOS_CHANGED]: Schema.Record(
    Schema.String,
    hostReadOf(Schema.Struct({ version: Schema.String, url: Schema.String })),
  ),
  [GATEWAY_EVENT.LIVE_READ_CHANGED]: Schema.Struct({
    read: Schema.Literals(Object.values(LIVE_READ)),
    held: Schema.Unknown,
  }),
  [GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED]: agentAccountInboxAnswerViewSchema,
  [GATEWAY_EVENT.INBOX_ITEMS_CHANGED]: inboxReadSchema,
  [GATEWAY_EVENT.INBOX_OLDER_CHANGED]: hostReadOf(inboxItemsSchema),
  [GATEWAY_EVENT.INBOX_FOUND_CHANGED]: Schema.Struct({
    [INBOX_SEARCH_PLACE.EVERYTHING]: Schema.optionalKey(inboxFoundSchema),
    [INBOX_SEARCH_PLACE.INBOX]: Schema.optionalKey(inboxFoundSchema),
  }),
  [GATEWAY_EVENT.INBOX_STARTS_CHANGED]: Schema.Struct({
    starts: Schema.Array(inboxStartSchema),
    refused: Schema.optionalKey(
      Schema.Array(Schema.Struct({ ...inboxStartSchema.fields, failure: callFailureSchema })),
    ),
  }),
  [GATEWAY_EVENT.MESSAGE_SENDS_CHANGED]: Schema.Struct({
    queued: Schema.Array(Schema.Union([queuedInboxMessageSchema, queuedChatSendSchema])),
    refused: Schema.optionalKey(
      Schema.Array(
        Schema.Union([
          Schema.Struct({ ...queuedInboxMessageSchema.fields, ...refusedFields }),
          Schema.Struct({ ...queuedChatSendSchema.fields, ...refusedFields }),
        ]),
      ),
    ),
  }),
  [GATEWAY_EVENT.INBOX_WORDS_MOVED]: Schema.Struct({ moved: Schema.Number }),
  [GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED]: Schema.Record(
    Schema.String,
    Schema.Record(Schema.String, hostReadOf(heldRow<AccountPreferencesLive>())),
  ),
  [GATEWAY_EVENT.THIS_MAC_HOST_CHANGED]: Schema.Record(
    Schema.String,
    hostReadOf(
      Schema.Struct({
        deviceId: Schema.optionalKey(Schema.String),
        machineId: Schema.optionalKey(Schema.String),
        enrolled: Schema.optionalKey(Schema.Boolean),
        agentFolders: Schema.optionalKey(Schema.Number),
        needsApproval: Schema.optionalKey(Schema.Boolean),
        setupFailed: Schema.optionalKey(Schema.Boolean),
        wontStart: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  ),
  [GATEWAY_EVENT.PORT_FORWARDS_CHANGED]: portForwardingSchema,
  [GATEWAY_EVENT.MIRRORS_CHANGED]: mirrorStandingsSchema,
  [GATEWAY_EVENT.OFFLINE_REFUSED_CHANGED]: Schema.Struct({ count: Schema.Number }),
  [GATEWAY_EVENT.SYNC_APPLIED_CHANGED]: Schema.Struct({ families: syncFamiliesSchema }),
  [GATEWAY_EVENT.MACHINE_COMMAND_ASKS_CHANGED]: machineCommandAsksSchema,
  [GATEWAY_EVENT.MACHINE_COMMAND_DEVICE_CHANGED]: machineCommandDeviceSchema,
} as const satisfies {
  readonly [Kind in GatewayEventKind]: Schema.Top;
};

export type HostEventKind = keyof typeof GATEWAY_PAYLOAD;

export type GatewayPayload<Kind extends HostEventKind> = (typeof GATEWAY_PAYLOAD)[Kind]["Type"];

export type EmitGatewayEvent = <Kind extends HostEventKind>(
  kind: Kind,
  payload: GatewayPayload<Kind>,
) => void;
