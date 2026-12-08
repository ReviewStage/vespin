import type { AccountSnapshot } from "@repo/credentials/snapshot";
import {
  type AgentAccountInboxAnswerView,
  agentAccountInboxAnswerViewSchema,
} from "@repo/features/agent-view";
import type { ProductEventName, ProductEventPropertiesFor } from "@repo/features/analytics";
import {
  type BrowserLiveClosedEvent,
  type BrowserLiveMessageEvent,
  browserLiveClosedEventSchema,
  browserLiveMessageEventSchema,
} from "@repo/features/browser-live-acts";
import type { LiveRead } from "@repo/features/live-wire";
import { type MirrorStandings, mirrorStandingsSchema } from "@repo/features/mirror-steps";
import { type PortForwarding, portForwardingSchema } from "@repo/features/port-forward-acts";
import { SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import {
  type ListedTasksView,
  TASK_CALL_FAILURE,
  type TasksPageAnswer,
  type TasksPageParams,
  tasksPageAnswerSchema,
} from "@repo/features/tasks-view";
import {
  type TerminalCreatedActAnswer,
  type TerminalResumedActAnswer,
  type TerminalStateEvent,
  type TerminalsActAnswer,
  terminalCreatedActAnswerSchema,
  terminalOutputEventSchema,
  terminalResumedActAnswerSchema,
  terminalStateEventSchema,
  terminalsActAnswerSchema,
} from "@repo/features/terminal-view";
import {
  carried,
  GATEWAY_EVENT,
  GATEWAY_METHOD,
  type GatewayCallResult,
  type GatewayClient,
  gatewayEventReader,
} from "@repo/gateway";
import type { AppSettings } from "@repo/settings/wire";
import {
  EXCESS_KEYS,
  isRecord,
  isWireBoolean,
  isWireNumber,
  isWireString,
  type UnparsedWireValue,
  type WireRecord,
} from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Effect, Schema as EffectSchema, Option, Predicate, Result } from "effect";
import { Base64 } from "effect/encoding";
import type {
  AppAccessSlice,
  AppAccountPreferences,
  AppHostRead,
  AppInboxFoundPlaces,
  AppInboxItems,
  AppInboxRead,
  AppInboxStarts,
  AppThisMacHosts,
  AppWorkspacePhotos,
  SessionReplayState,
} from "./app-state.js";
import {
  type MachineCommandAsk,
  machineCommandAsksSchema,
  machineCommandDeviceSchema,
} from "./machine-command-ask.js";

export interface HostBootstrap {
  settings: AppSettings;
  account: AccountSnapshot;
  sessionReplay: SessionReplayState;
  access: AppAccessSlice;
  syncApplied: readonly SyncSwitch[];
  syncWaiting?: boolean;
}

interface HostSettingsChange {
  settings: AppSettings;
  reporter?: string;
}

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
  onInboxWordsMoved(listener: (moved: number) => void): () => void;
  onAccountPreferencesChanged(listener: (held: AppAccountPreferences) => void): () => void;
  onSettingsChanged(listener: (change: HostSettingsChange) => void): () => void;
  onAccountChanged(listener: (account: AccountSnapshot) => void): () => void;
  onAccountAccessChanged(listener: (access: AppAccessSlice) => void): () => void;
  onSessionReplayChanged(listener: (replay: SessionReplayState) => void): () => void;
  onSyncAppliedChanged(
    listener: (families: readonly SyncSwitch[], waiting: boolean) => void,
  ): () => void;
  onTasksChanged(listener: (view: ListedTasksView) => void): () => void;
  onMachineCommandAsksChanged(listener: (asks: readonly MachineCommandAsk[]) => void): () => void;
  onMachineCommandDeviceChanged(listener: (deviceId: string | undefined) => void): () => void;
  onOfflineRefusedChanged(listener: (count: number) => void): () => void;
  terminalList(params: { agentId: string }): Effect.Effect<TerminalsActAnswer | undefined>;
  terminalCreate(params: {
    agentId: string;
    title?: string | undefined;
  }): Effect.Effect<TerminalCreatedActAnswer | undefined>;
  terminalRename(params: {
    agentId: string;
    terminalId: string;
    title: string;
  }): Effect.Effect<TerminalsActAnswer | undefined>;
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

function answerOf<Answer, Encoded, Unanswered>(
  schema: EffectSchema.Codec<Answer, Encoded>,
  unanswered: Unanswered,
) {
  return (answer: GatewayCallResult): Answer | Unanswered =>
    (answer.ok
      ? Result.getOrUndefined(readEither(schema, { excess: EXCESS_KEYS.DROP })(answer.result))
      : undefined) ?? unanswered;
}

interface HostOperatorOptions {
  client: GatewayClient;
  report: (message: string) => void;
}

function record(result: GatewayCallResult): WireRecord | undefined {
  return result.ok && isRecord(result.result) ? result.result : undefined;
}

function answered<Value>(value: UnparsedWireValue): Value | undefined {
  // SAFETY: the host is our own authenticated process answering the shape the method documents; the act's own answer guard re-checks it before a renderer sees it.
  return value === undefined ? undefined : (value as Value);
}

export interface LiveReadChanged {
  readonly read: LiveRead;
  readonly held: unknown;
}

const TASK_UNANSWERED = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;

const syncAppliedSchema = EffectSchema.Struct({
  families: EffectSchema.Array(EffectSchema.Literals(SYNC_SWITCHES)),
  waiting: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export function createHostOperator(options: HostOperatorOptions): HostOperator {
  const { client } = options;

  const fire = (result: Effect.Effect<GatewayCallResult>): Effect.Effect<void> =>
    Effect.asVoid(result);

  const on = gatewayEventReader(client);

  return {
    bootstrap: () =>
      Effect.map(client.call(GATEWAY_METHOD.CLIENT_BOOTSTRAP), (answer) =>
        Option.fromUndefinedOr(answered<HostBootstrap>(record(answer))),
      ),
    onThisMacHostChanged: (listener) =>
      on(
        GATEWAY_EVENT.THIS_MAC_HOST_CHANGED,
        (payload) => (isRecord(payload) ? answered<AppThisMacHosts>(payload) : undefined),
        listener,
      ),
    settingsSnapshot: () =>
      Effect.map(client.call(GATEWAY_METHOD.SETTINGS_SNAPSHOT), (answer) =>
        Option.fromUndefinedOr(answered<AppSettings>(record(answer)?.settings)),
      ),
    accountSnapshot: () =>
      Effect.map(client.call(GATEWAY_METHOD.ACCOUNT_SNAPSHOT), (answer) =>
        Option.fromUndefinedOr(answered<AccountSnapshot>(record(answer)?.account)),
      ),
    recordEvent: (name, properties) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) =>
        fire(
          client.call(GATEWAY_METHOD.ANALYTICS_RECORD, {
            event: { name, at, properties: carried(properties) },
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
    onWorkspacePhotosChanged: (listener) =>
      on(
        GATEWAY_EVENT.WORKSPACE_PHOTOS_CHANGED,
        (payload) => (isRecord(payload) ? answered<AppWorkspacePhotos>(payload) : undefined),
        listener,
      ),
    onLiveReadChanged: (listener) =>
      on(
        GATEWAY_EVENT.LIVE_READ_CHANGED,
        (payload) =>
          isRecord(payload) && isWireString(payload.read)
            ? answered<LiveReadChanged>(payload)
            : undefined,
        listener,
      ),
    agentAccountInboxFollow: () =>
      fire(client.call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW, {})),
    agentAccountInboxUnfollow: () =>
      fire(client.call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_UNFOLLOW, {})),
    managerThreadsHold: () => fire(client.call(GATEWAY_METHOD.AGENTS_MANAGER_THREADS_HOLD, {})),
    managerThreadsUnhold: () => fire(client.call(GATEWAY_METHOD.AGENTS_MANAGER_THREADS_UNHOLD, {})),
    laterHold: () => fire(client.call(GATEWAY_METHOD.ACCOUNT_LATER_HOLD, {})),
    laterUnhold: () => fire(client.call(GATEWAY_METHOD.ACCOUNT_LATER_UNHOLD, {})),
    onAccountInboxChanged: (listener) =>
      on(
        GATEWAY_EVENT.ACCOUNT_INBOX_CHANGED,
        (payload) =>
          Result.getOrUndefined(
            readEither(agentAccountInboxAnswerViewSchema, { excess: EXCESS_KEYS.DROP })(payload),
          ),
        listener,
      ),
    onAccountPreferencesChanged: (listener) =>
      on(
        GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED,
        (payload) => (isRecord(payload) ? answered<AppAccountPreferences>(payload) : undefined),
        listener,
      ),
    onInboxItemsChanged: (listener) =>
      on(
        GATEWAY_EVENT.INBOX_ITEMS_CHANGED,
        (payload) => (isRecord(payload) ? answered<AppInboxRead>(payload) : undefined),
        listener,
      ),
    onInboxOlderChanged: (listener) =>
      on(
        GATEWAY_EVENT.INBOX_OLDER_CHANGED,
        (payload) =>
          isRecord(payload) ? answered<AppHostRead<AppInboxItems>>(payload) : undefined,
        listener,
      ),
    onInboxFoundChanged: (listener) =>
      on(
        GATEWAY_EVENT.INBOX_FOUND_CHANGED,
        (payload) => (isRecord(payload) ? answered<AppInboxFoundPlaces>(payload) : undefined),
        listener,
      ),
    onInboxStartsChanged: (listener) =>
      on(
        GATEWAY_EVENT.INBOX_STARTS_CHANGED,
        (payload) =>
          isRecord(payload) && Array.isArray(payload.starts)
            ? answered<AppInboxStarts>(payload)
            : undefined,
        listener,
      ),
    onInboxWordsMoved: (listener) =>
      on(
        GATEWAY_EVENT.INBOX_WORDS_MOVED,
        (payload) => (isRecord(payload) && isWireNumber(payload.moved) ? payload.moved : undefined),
        listener,
      ),
    onSettingsChanged: (listener) =>
      on(
        GATEWAY_EVENT.SETTINGS_CHANGED,
        (payload): HostSettingsChange | undefined => {
          if (!isRecord(payload) || !isRecord(payload.settings)) return undefined;
          const settings = answered<AppSettings>(payload.settings);

          if (!settings) return undefined;

          return {
            settings,
            ...(isWireString(payload.reporter) ? { reporter: payload.reporter } : undefined),
          };
        },
        listener,
      ),
    onAccountChanged: (listener) =>
      on(
        GATEWAY_EVENT.ACCOUNT_CHANGED,
        (payload) => (isRecord(payload) ? answered<AccountSnapshot>(payload) : undefined),
        listener,
      ),
    onAccountAccessChanged: (listener) =>
      on(
        GATEWAY_EVENT.ACCOUNT_ACCESS_CHANGED,
        (payload): AppAccessSlice | undefined =>
          isRecord(payload) && isWireBoolean(payload.admin)
            ? {
                admin: payload.admin,
                ...(payload.pending === true ? { pending: true } : undefined),
                ...(isWireNumber(payload.supportAccessUntil)
                  ? { supportAccessUntil: payload.supportAccessUntil }
                  : undefined),
              }
            : undefined,
        listener,
      ),
    onOfflineRefusedChanged: (listener) =>
      on(
        GATEWAY_EVENT.OFFLINE_REFUSED_CHANGED,
        (payload) => (isRecord(payload) && isWireNumber(payload.count) ? payload.count : undefined),
        listener,
      ),
    onTasksChanged: (listener) =>
      on(
        GATEWAY_EVENT.TASKS_CHANGED,
        (payload) => (isRecord(payload) ? answered<ListedTasksView>(payload) : undefined),
        listener,
      ),
    onMachineCommandAsksChanged: (listener) =>
      on(
        GATEWAY_EVENT.MACHINE_COMMAND_ASKS_CHANGED,
        (payload) =>
          Result.getOrUndefined(
            readEither(machineCommandAsksSchema, { excess: EXCESS_KEYS.DROP })(payload),
          )?.asks,
        listener,
      ),
    onMachineCommandDeviceChanged: (listener) =>
      on(
        GATEWAY_EVENT.MACHINE_COMMAND_DEVICE_CHANGED,
        (payload) =>
          Result.getOrUndefined(
            readEither(machineCommandDeviceSchema, { excess: EXCESS_KEYS.DROP })(payload),
          ),
        (device) => listener(device.deviceId),
      ),
    terminalList: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_LIST, { agentId: params.agentId }),
        answerOf(terminalsActAnswerSchema, undefined),
      ),
    terminalCreate: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_CREATE, {
          agentId: params.agentId,
          ...(params.title === undefined ? undefined : { title: params.title }),
        }),
        answerOf(terminalCreatedActAnswerSchema, undefined),
      ),
    terminalRename: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.TERMINALS_RENAME, {
          agentId: params.agentId,
          terminalId: params.terminalId,
          title: params.title,
        }),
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
      on(
        GATEWAY_EVENT.TERMINAL_OUTPUT,
        (payload) => {
          const output = Result.getOrUndefined(readEither(terminalOutputEventSchema)(payload));

          if (output === undefined) return undefined;
          const bytes = Base64.decode(output.data);

          return Result.isSuccess(bytes)
            ? { connectionId: output.connectionId, data: bytes.success }
            : undefined;
        },
        listener,
      ),
    onTerminalState: (listener) =>
      on(
        GATEWAY_EVENT.TERMINAL_STATE,
        (payload) => Result.getOrUndefined(readEither(terminalStateEventSchema)(payload)),
        listener,
      ),
    mirrorEnsure: (params) =>
      Effect.map(
        client.call(GATEWAY_METHOD.MIRRORS_ENSURE, { agentId: params.agentId }),
        (answer) => {
          const folder = record(answer)?.folder;

          return Predicate.isString(folder) ? folder : undefined;
        },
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
    onBrowserLiveMessage: (listener) =>
      on(
        GATEWAY_EVENT.BROWSER_LIVE_MESSAGE,
        (payload) => Result.getOrUndefined(readEither(browserLiveMessageEventSchema)(payload)),
        listener,
      ),
    onBrowserLiveClosed: (listener) =>
      on(
        GATEWAY_EVENT.BROWSER_LIVE_CLOSED,
        (payload) => Result.getOrUndefined(readEither(browserLiveClosedEventSchema)(payload)),
        listener,
      ),
    onPortForwardingChanged: (listener) =>
      on(
        GATEWAY_EVENT.PORT_FORWARDS_CHANGED,
        (payload) => {
          const read = readEither(portForwardingSchema)(payload);

          return Result.isSuccess(read) ? { forwarding: read.success } : undefined;
        },
        ({ forwarding }) => listener(forwarding),
      ),
    onMirrorsChanged: (listener) =>
      on(
        GATEWAY_EVENT.MIRRORS_CHANGED,
        (payload) => {
          const read = readEither(mirrorStandingsSchema)(payload);

          return Result.isSuccess(read) ? { mirrors: read.success } : undefined;
        },
        ({ mirrors }) => listener(mirrors),
      ),
    onSessionReplayChanged: (listener) =>
      on(
        GATEWAY_EVENT.SESSION_REPLAY_CHANGED,
        (payload): SessionReplayState | undefined =>
          isRecord(payload) && isWireBoolean(payload.permitted)
            ? {
                permitted: payload.permitted,
                ...(isWireString(payload.accountId) ? { accountId: payload.accountId } : undefined),
                ...(isWireString(payload.name) ? { name: payload.name } : undefined),
                ...(isWireString(payload.email) ? { email: payload.email } : undefined),
              }
            : undefined,
        listener,
      ),
    onSyncAppliedChanged: (listener) =>
      on(
        GATEWAY_EVENT.SYNC_APPLIED_CHANGED,
        (payload) => {
          const read = readEither(syncAppliedSchema, { excess: EXCESS_KEYS.DROP })(payload);

          return Result.isSuccess(read) ? read.success : undefined;
        },
        ({ families, waiting }) => listener(families, waiting === true),
      ),
  };
}
