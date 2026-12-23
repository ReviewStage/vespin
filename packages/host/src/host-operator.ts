import { type AccountSnapshot, accountSnapshotSchema } from "@repo/credentials/snapshot";
import type { AgentAccountInboxAnswerView } from "@repo/features/agent-view";
import type { ProductEventName, ProductEventPropertiesFor } from "@repo/features/analytics";
import type {
  BrowserLiveClosedEvent,
  BrowserLiveMessageEvent,
} from "@repo/features/browser-live-acts";
import type { MirrorStandings } from "@repo/features/mirror-steps";
import type { PortForwarding } from "@repo/features/port-forward-acts";
import type { SyncSwitch } from "@repo/features/sync-families";
import {
  type ListedTasksView,
  TASK_CALL_FAILURE,
  type TasksPageAnswer,
  type TasksPageParams,
  tasksPageAnswerSchema,
} from "@repo/features/tasks-view";
import {
  type TerminalResumedActAnswer,
  type TerminalStateEvent,
  type TerminalsActAnswer,
  terminalResumedActAnswerSchema,
  terminalsActAnswerSchema,
} from "@repo/features/terminal-view";
import {
  GATEWAY_EVENT,
  GATEWAY_METHOD,
  type GatewayCallResult,
  type GatewayClient,
} from "@repo/gateway";
import { type AppSettings, appSettingsSchema } from "@repo/settings/wire";
import { Clock, Effect, Option, Result, Schema } from "effect";
import { Base64 } from "effect/encoding";
import type {
  AppAccessSlice,
  AppAccountPreferences,
  AppHostRead,
  AppInboxFoundPlaces,
  AppInboxItems,
  AppInboxRead,
  AppInboxStarts,
  AppMessageSends,
  AppThisMacHosts,
  AppWorkspacePhotos,
  SessionReplayState,
} from "./app-state.js";
import {
  accessSliceSchema,
  GATEWAY_PAYLOAD,
  type GatewayPayload,
  sessionReplayStateSchema,
  syncFamiliesSchema,
} from "./gateway-payloads.js";
import type { MachineCommandAsk } from "./machine-command-ask.js";

export interface HostBootstrap {
  settings: AppSettings;
  account: AccountSnapshot;
  sessionReplay: SessionReplayState;
  access: AppAccessSlice;
  syncApplied: readonly SyncSwitch[];
}

type HostSettingsChange = GatewayPayload<typeof GATEWAY_EVENT.SETTINGS_CHANGED>;

export interface HostOperator {
  bootstrap(): Effect.Effect<Option.Option<HostBootstrap>>;
  settingsSnapshot(): Effect.Effect<Option.Option<AppSettings>>;
  onThisMacHostChanged(listener: (held: AppThisMacHosts) => void): () => void;
  accountSnapshot(): Effect.Effect<Option.Option<AccountSnapshot>>;
  recordEvent<Name extends ProductEventName>(
    name: Name,
    properties: ProductEventPropertiesFor<Name>,
  ): Effect.Effect<void>;
  tasksResync(): Effect.Effect<void>;
  tasksRegained(): Effect.Effect<void>;
  workspacesRefresh(): Effect.Effect<void>;
  tasksPage(params: TasksPageParams): Effect.Effect<TasksPageAnswer>;
  onWorkspacePhotosChanged(listener: (held: AppWorkspacePhotos) => void): () => void;
  onLiveReadChanged(listener: (changed: LiveReadChanged) => void): () => void;
  agentAccountInboxFollow(): Effect.Effect<void>;
  agentAccountInboxUnfollow(): Effect.Effect<void>;
  managerThreadsHold(): Effect.Effect<void>;
  managerThreadsUnhold(): Effect.Effect<void>;
  laterHold(): Effect.Effect<void>;
  laterUnhold(): Effect.Effect<void>;
  onAccountInboxChanged(listener: (answer: AgentAccountInboxAnswerView) => void): () => void;
  onInboxItemsChanged(listener: (read: AppInboxRead) => void): () => void;
  onInboxOlderChanged(listener: (read: AppHostRead<AppInboxItems>) => void): () => void;
  onInboxFoundChanged(listener: (found: AppInboxFoundPlaces) => void): () => void;
  onInboxStartsChanged(listener: (starts: AppInboxStarts) => void): () => void;
  onMessageSendsChanged(listener: (sends: AppMessageSends) => void): () => void;
  onInboxWordsMoved(listener: (moved: number) => void): () => void;
  onAccountPreferencesChanged(listener: (held: AppAccountPreferences) => void): () => void;
  onSettingsChanged(listener: (change: HostSettingsChange) => void): () => void;
  onAccountChanged(listener: (account: AccountSnapshot) => void): () => void;
  onAccountAccessChanged(listener: (access: AppAccessSlice) => void): () => void;
  onSessionReplayChanged(listener: (replay: SessionReplayState) => void): () => void;
  onSyncAppliedChanged(listener: (families: readonly SyncSwitch[]) => void): () => void;
  onTasksChanged(listener: (view: ListedTasksView) => void): () => void;
  onMachineCommandAsksChanged(listener: (asks: readonly MachineCommandAsk[]) => void): () => void;
  onMachineCommandDeviceChanged(listener: (deviceId: string | undefined) => void): () => void;
  onOfflineRefusedChanged(listener: (count: number) => void): () => void;
  terminalList(params: { agentId: string }): Effect.Effect<TerminalsActAnswer | undefined>;
  terminalKill(params: {
    agentId: string;
    terminalId: string;
  }): Effect.Effect<TerminalsActAnswer | undefined>;
  terminalResume(params: { agentId: string }): Effect.Effect<TerminalResumedActAnswer | undefined>;
  terminalConnect(params: {
    connectionId: string;
    agentId: string;
    terminalId: string;
    cols: number;
    rows: number;
  }): Effect.Effect<boolean>;
  terminalInput(params: { connectionId: string; data: string }): Effect.Effect<void>;
  terminalResize(params: { connectionId: string; cols: number; rows: number }): Effect.Effect<void>;
  terminalAck(params: { connectionId: string; bytes: number }): Effect.Effect<void>;
  terminalDisconnect(params: { connectionId: string }): Effect.Effect<void>;
  terminalWake(): Effect.Effect<void>;
  onTerminalOutput(
    listener: (output: { connectionId: string; data: Uint8Array }) => void,
  ): () => void;
  onTerminalState(listener: (state: TerminalStateEvent) => void): () => void;
  mirrorEnsure(params: { agentId: string }): Effect.Effect<string | undefined>;
  browserLiveConnect(params: {
    connectionId: string;
    agentId: string;
    tabId: string;
  }): Effect.Effect<boolean>;
  browserLiveSend(params: { connectionId: string; text: string }): Effect.Effect<void>;
  browserLiveDisconnect(params: { connectionId: string }): Effect.Effect<void>;
  onBrowserLiveMessage(listener: (message: BrowserLiveMessageEvent) => void): () => void;
  onBrowserLiveClosed(listener: (closed: BrowserLiveClosedEvent) => void): () => void;
  onPortForwardingChanged(listener: (forwarding: PortForwarding) => void): () => void;
  onMirrorsChanged(listener: (mirrors: MirrorStandings) => void): () => void;
}

function answerOf<Answer, Unanswered>(
  schema: Schema.ConstraintDecoder<Answer>,
  unanswered: Unanswered,
) {
  const decode = Schema.decodeUnknownOption(schema);

  return (answer: GatewayCallResult): Answer | Unanswered =>
    answer.ok ? Option.getOrElse(decode(answer.result), () => unanswered) : unanswered;
}

function heldOf<Answer>(schema: Schema.Schema<Answer>) {
  const stands = Schema.is(schema);

  return (answer: GatewayCallResult): Option.Option<Answer> =>
    answer.ok && stands(answer.result) ? Option.some(answer.result) : Option.none();
}

interface HostOperatorOptions {
  client: GatewayClient;
  report: (message: string) => void;
}

export type LiveReadChanged = GatewayPayload<typeof GATEWAY_EVENT.LIVE_READ_CHANGED>;

const TASK_UNANSWERED = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;

const bootstrapSchema = Schema.Struct({
  settings: appSettingsSchema,
  account: accountSnapshotSchema,
  sessionReplay: sessionReplayStateSchema,
  access: accessSliceSchema,
  syncApplied: syncFamiliesSchema,
});

const settingsAnswerSchema = Schema.Struct({ settings: appSettingsSchema });

const accountAnswerSchema = Schema.Struct({ account: accountSnapshotSchema });

const mirrorAnswerSchema = Schema.Struct({ folder: Schema.String });

export function createHostOperator(options: HostOperatorOptions): HostOperator {
  const { client, report } = options;

  const fire = (result: Effect.Effect<GatewayCallResult>): Effect.Effect<void> =>
    Effect.asVoid(result);

  const on = <Kind extends keyof typeof GATEWAY_PAYLOAD>(
    kind: Kind,
    listener: (payload: GatewayPayload<Kind>) => void,
  ) => {
    const schema: Schema.Schema<GatewayPayload<Kind>> = GATEWAY_PAYLOAD[kind];
    const stands = Schema.is(schema);

    return client.on(kind, ({ payload }) => {
      if (stands(payload)) listener(payload);
      else report(`the host told ${kind} in a shape its client does not read`);
    });
  };

  return {
    bootstrap: () =>
      Effect.map(client.call(GATEWAY_METHOD.CLIENT_BOOTSTRAP), heldOf(bootstrapSchema)),
    onThisMacHostChanged: (listener) => on(GATEWAY_EVENT.THIS_MAC_HOST_CHANGED, listener),
    settingsSnapshot: () =>
      Effect.map(client.call(GATEWAY_METHOD.SETTINGS_SNAPSHOT), (answer) =>
        Option.map(heldOf(settingsAnswerSchema)(answer), ({ settings }) => settings),
      ),
    accountSnapshot: () =>
      Effect.map(client.call(GATEWAY_METHOD.ACCOUNT_SNAPSHOT), (answer) =>
        Option.map(heldOf(accountAnswerSchema)(answer), ({ account }) => account),
      ),
    recordEvent: (name, properties) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) =>
        fire(
          client.call(GATEWAY_METHOD.ANALYTICS_RECORD, {
            event: { name, at, properties: properties },
          }),
        ),
      ),
    tasksResync: () => fire(client.call(GATEWAY_METHOD.TASKS_RESYNC)),
    tasksRegained: () => fire(client.call(GATEWAY_METHOD.TASKS_REGAINED)),
    workspacesRefresh: () => fire(client.call(GATEWAY_METHOD.WORKSPACES_REFRESH)),
    tasksPage: (params) =>
      Effect.map(
        client.call(
          GATEWAY_METHOD.TASKS_PAGE,
          "taskId" in params
            ? { taskId: params.taskId, pageId: params.pageId, version: params.version }
            : { agentId: params.agentId, pageId: params.pageId, version: params.version },
        ),
        answerOf(tasksPageAnswerSchema, TASK_UNANSWERED),
      ),
    onWorkspacePhotosChanged: (listener) => on(GATEWAY_EVENT.WORKSPACE_PHOTOS_CHANGED, listener),
    onLiveReadChanged: (listener) => on(GATEWAY_EVENT.LIVE_READ_CHANGED, listener),
    agentAccountInboxFollow: () =>
      fire(client.call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW, {})),
    agentAccountInboxUnfollow: () =>
      fire(client.call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_UNFOLLOW, {})),
    managerThreadsHold: () => fire(client.call(GATEWAY_METHOD.AGENTS_MANAGER_THREADS_HOLD, {})),
    managerThreadsUnhold: () => fire(client.call(GATEWAY_METHOD.AGENTS_MANAGER_THREADS_UNHOLD, {})),
    laterHold: () => fire(client.call(GATEWAY_METHOD.ACCOUNT_LATER_HOLD, {})),
    laterUnhold: () => fire(client.call(GATEWAY_METHOD.ACCOUNT_LATER_UNHOLD, {})),
    onAccountInboxChanged: (listener) => on(GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED, listener),
    onAccountPreferencesChanged: (listener) =>
      on(GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED, listener),
    onInboxItemsChanged: (listener) => on(GATEWAY_EVENT.INBOX_ITEMS_CHANGED, listener),
    onInboxOlderChanged: (listener) => on(GATEWAY_EVENT.INBOX_OLDER_CHANGED, listener),
    onInboxFoundChanged: (listener) => on(GATEWAY_EVENT.INBOX_FOUND_CHANGED, listener),
    onInboxStartsChanged: (listener) => on(GATEWAY_EVENT.INBOX_STARTS_CHANGED, listener),
    onMessageSendsChanged: (listener) => on(GATEWAY_EVENT.MESSAGE_SENDS_CHANGED, listener),
    onInboxWordsMoved: (listener) =>
      on(GATEWAY_EVENT.INBOX_WORDS_MOVED, ({ moved }) => listener(moved)),
    onSettingsChanged: (listener) => on(GATEWAY_EVENT.SETTINGS_CHANGED, listener),
    onAccountChanged: (listener) => on(GATEWAY_EVENT.ACCOUNT_CHANGED, listener),
    onAccountAccessChanged: (listener) => on(GATEWAY_EVENT.ACCOUNT_ACCESS_CHANGED, listener),
    onOfflineRefusedChanged: (listener) =>
      on(GATEWAY_EVENT.OFFLINE_REFUSED_CHANGED, ({ count }) => listener(count)),
    onTasksChanged: (listener) => on(GATEWAY_EVENT.TASKS_CHANGED, listener),
    onMachineCommandAsksChanged: (listener) =>
      on(GATEWAY_EVENT.MACHINE_COMMAND_ASKS_CHANGED, ({ asks }) => listener(asks)),
    onMachineCommandDeviceChanged: (listener) =>
      on(GATEWAY_EVENT.MACHINE_COMMAND_DEVICE_CHANGED, ({ deviceId }) => listener(deviceId)),
    terminalList: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_LIST, { agentId: params.agentId }),
        answerOf(terminalsActAnswerSchema, undefined),
      ),
    terminalKill: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_KILL, {
          agentId: params.agentId,
          terminalId: params.terminalId,
        }),
        answerOf(terminalsActAnswerSchema, undefined),
      ),
    terminalResume: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_RESUME, { agentId: params.agentId }),
        answerOf(terminalResumedActAnswerSchema, undefined),
      ),
    terminalConnect: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_CONNECT, {
          connectionId: params.connectionId,
          agentId: params.agentId,
          terminalId: params.terminalId,
          cols: params.cols,
          rows: params.rows,
        }),
        (answer) => answer.ok,
      ),
    terminalInput: (params) =>
      fire(
        client.call(GATEWAY_METHOD.TERMINALS_INPUT, {
          connectionId: params.connectionId,
          data: params.data,
        }),
      ),
    terminalResize: (params) =>
      fire(
        client.call(GATEWAY_METHOD.TERMINALS_RESIZE, {
          connectionId: params.connectionId,
          cols: params.cols,
          rows: params.rows,
        }),
      ),
    terminalAck: (params) =>
      fire(
        client.call(GATEWAY_METHOD.TERMINALS_ACK, {
          connectionId: params.connectionId,
          bytes: params.bytes,
        }),
      ),
    terminalDisconnect: (params) =>
      fire(client.call(GATEWAY_METHOD.TERMINALS_DISCONNECT, { connectionId: params.connectionId })),
    terminalWake: () => fire(client.call(GATEWAY_METHOD.TERMINALS_WAKE)),
    onTerminalOutput: (listener) =>
      on(GATEWAY_EVENT.TERMINAL_OUTPUT, ({ connectionId, data }) => {
        const bytes = Base64.decode(data);

        if (Result.isSuccess(bytes)) listener({ connectionId, data: bytes.success });
      }),
    onTerminalState: (listener) => on(GATEWAY_EVENT.TERMINAL_STATE, listener),
    mirrorEnsure: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.MIRRORS_ENSURE, { agentId: params.agentId }),
        (answer) => answerOf(mirrorAnswerSchema, undefined)(answer)?.folder,
      ),
    browserLiveConnect: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.BROWSER_LIVE_CONNECT, {
          connectionId: params.connectionId,
          agentId: params.agentId,
          tabId: params.tabId,
        }),
        (answer) => answer.ok,
      ),
    browserLiveSend: (params) =>
      fire(
        client.call(GATEWAY_METHOD.BROWSER_LIVE_SEND, {
          connectionId: params.connectionId,
          text: params.text,
        }),
      ),
    browserLiveDisconnect: (params) =>
      fire(
        client.call(GATEWAY_METHOD.BROWSER_LIVE_DISCONNECT, { connectionId: params.connectionId }),
      ),
    onBrowserLiveMessage: (listener) => on(GATEWAY_EVENT.BROWSER_LIVE_MESSAGE, listener),
    onBrowserLiveClosed: (listener) => on(GATEWAY_EVENT.BROWSER_LIVE_CLOSED, listener),
    onPortForwardingChanged: (listener) => on(GATEWAY_EVENT.PORT_FORWARDS_CHANGED, listener),
    onMirrorsChanged: (listener) => on(GATEWAY_EVENT.MIRRORS_CHANGED, listener),
    onSessionReplayChanged: (listener) => on(GATEWAY_EVENT.SESSION_REPLAY_CHANGED, listener),
    onSyncAppliedChanged: (listener) =>
      on(GATEWAY_EVENT.SYNC_APPLIED_CHANGED, ({ families }) => listener(families)),
  };
}
