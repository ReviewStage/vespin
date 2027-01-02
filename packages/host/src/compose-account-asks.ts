import type { HostedAgentClient } from "@repo/features";
import type {
  ChatGptDevicePollAnswerView,
  ChatGptDeviceStartAnswerView,
  GeminiPlanPollAnswerView,
  GeminiPlanStartAnswerView,
  GitHubTokenAnswerView,
  GitHubTokenSaveParams,
  MemorySaveParams,
  ProviderKeyForAgentsParams,
  ProviderKeyRemoveParams,
  ProviderKeySaveParams,
  ProviderKeysAnswerView,
  SoundAddParams,
  SubscriptionLabelParams,
  SubscriptionOrderParams,
} from "@repo/features/agent-view";
import { AGENT_CALL_FAILURE, type SentListParams } from "@repo/features/agent-view";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { allowedCommandsAnswerSchema } from "@repo/features/allowed-command-wire";
import { looksLikeCredential } from "@repo/features/credential-shape";
import { type FailureFacts, GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { githubTokenAnswerSchema } from "@repo/features/github-token-wire";
import { HOSTS_READ } from "@repo/features/host-live";
import type { DevicePresenceAnswer } from "@repo/features/host-wire";
import { LATER_READ } from "@repo/features/later-live";
import { LIVE_READ } from "@repo/features/live-wire";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import { MACHINES_READ } from "@repo/features/machine-live";
import { WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { CHATGPT_DEVICE_LOGIN, type ProviderKeysAnswer } from "@repo/features/provider-key-wire";
import { sentListedSchema } from "@repo/features/sent-wire";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import {
  declaredWrite,
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  type WriteDeclaration,
} from "@repo/sync";
import { Clock, Duration, Effect, Option, Schedule, Schema, type Scope } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import {
  type AccountGateDependencies,
  type Asked,
  askedOf,
  gateClosed,
  gateOf,
} from "./account-gate.js";
import {
  type PreferenceRows,
  soundAdded,
  soundChosen,
  soundRenamed,
} from "./account-preferences-follow.js";
import {
  type AccountWorkspaceFollow,
  AccountWorkspaceKey,
  accountWorkspaceFollow,
} from "./account-workspace.js";
import {
  type AppAllowedCommandList,
  type AppDevicePresence,
  type AppGitHubToken,
  type AppProviderKeyList,
  NO_KEYS_HELD,
} from "./app-state.js";
import type { Composer } from "./composer.js";
import {
  type ACCOUNT_ASK_ACTS,
  ACCOUNT_ASK_FOLLOWS,
  type AGENT_ACTS,
  AGENT_FOLLOWS,
} from "./contract/index.js";
import { besidePool, besidePoolByInnerKey } from "./fetch-beside.js";
import {
  type AccountHeld,
  accountHeld,
  accountLive,
  type HeldFetch,
  heldFetch,
  unfetched,
} from "./held-fetch.js";
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import { heldHosts, hostRemove } from "./hosts-follow.js";
import { heldLater, laterChanged, laterPut, laterRemoved, laterSaved } from "./later-follow.js";
import { type HeldSlice, toldReads } from "./live-collection.js";
import { heldMachineAsks, machineAskAnswered } from "./machine-asks-follow.js";
import { heldMachines, machineChange, machineRemove } from "./machines-follow.js";
import {
  heldMemories,
  MemoriesKey,
  type MemoriesMade,
  type MemorySave,
  memoryDrawn,
  memoryForget,
  memorySave,
} from "./memory-follow.js";
import { keptProviderKeys } from "./provider-keys-follow.js";
import {
  ALLOWED_COMMANDS_KIND,
  GITHUB_TOKEN_KIND,
  githubTokenRemoved,
  githubTokenSaved,
  heldToAccount,
  PROVIDER_KEYS_KIND,
  providerKeyForAgentsSet,
  providerKeyRemoved,
  providerKeySaved,
  subscriptionRenamed,
  subscriptionsReordered,
} from "./settings-writes.js";
import { heldViewChoices, viewChoiceOverRow, viewChoiceWritten } from "./view-choices-follow.js";
import type { WindowFocus } from "./window-focus.js";

export type AccountAsksClient = Pick<
  HostedAgentClient,
  | "liveRead"
  | "devicePresence"
  | "machineAllowedApps"
  | "macAppIcon"
  | "removeHost"
  | "changeMachine"
  | "removeMachine"
  | "answerMachineAsk"
  | "readHostPairing"
  | "approveHostPairing"
  | "denyHostPairing"
  | "readProviderKeys"
  | "saveProviderKey"
  | "copyProviderKeys"
  | "removeProviderKey"
  | "useResetCredit"
  | "refreshPlanUsage"
  | "renameSubscription"
  | "setSubscriptionStopAt"
  | "setProviderKeyForAgents"
  | "reorderSubscriptions"
  | "startChatGptDeviceLogin"
  | "pollChatGptDeviceLogin"
  | "cancelChatGptDeviceLogin"
  | "startGeminiPlanLogin"
  | "pollGeminiPlanLogin"
  | "sendGeminiPlanLoginCode"
  | "cancelGeminiPlanLogin"
  | "readGitHubToken"
  | "readAllowedCommands"
  | "saveGitHubToken"
  | "removeGitHubToken"
  | "readSlackConfigToken"
  | "saveSlackConfigToken"
  | "removeSlackConfigToken"
  | "listSlackManagerApps"
  | "listSent"
  | "slackManagerAppInstallUrl"
  | "renameSlackManagerApp"
  | "readSlackMemberToken"
  | "connectSlackMemberToken"
  | "disconnectSlackMemberToken"
  | "forgetMemory"
  | "saveMemory"
  | "readSound"
  | "addSound"
  | "renameSound"
  | "removeSound"
  | "chooseSound"
  | "writeViewChoice"
  | "putLater"
  | "changeLater"
  | "removeLater"
  | "transcribeDictation"
  | "openVoiceSession"
  | "markActive"
  | "registerPushDevice"
  | "unregisterPushDevice"
  | "pushDeviceStatus"
  | "setPushDeviceNotify"
  | "registerLiveActivityStartToken"
  | "registerLiveActivityToken"
  | "endLiveActivity"
>;

export interface AccountAsksDependencies extends AccountGateDependencies {
  readonly kernel: Pick<HostKernel, "emit" | "now" | "createId"> &
    AccountGateDependencies["kernel"];
  readonly client: AccountAsksClient;
  readonly accountId: () => string | undefined;
  readonly preferenceRows: PreferenceRows;
  readonly focus: WindowFocus;
  readonly pool: EntityPool;
  readonly modelsMoved: Effect.Effect<void>;
  readonly repositoriesMoved: Effect.Effect<void>;
  readonly held?: HeldKeptStore | undefined;
  readonly member: () => { readonly userId: string; readonly name: string } | undefined;
}

export type AccountAsksAgentAct =
  | "HOSTS_REMOVE"
  | "MACHINES_CHANGE"
  | "MACHINES_REMOVE"
  | "MACHINE_ASK_ANSWER"
  | "HOSTS_ALLOWED_APPS"
  | "HOSTS_APP_ICON"
  | "HOSTS_PAIRING_READ"
  | "HOSTS_PAIRING_APPROVE"
  | "HOSTS_PAIRING_DENY";

export type AccountAsksAgentFollow =
  | "HOSTS_FOLLOW"
  | "HOSTS_PRESENCE_FOLLOW"
  | "MACHINES_FOLLOW"
  | "MACHINE_ASKS_FOLLOW";

type AccountAsksActs = HostActTable<typeof ACCOUNT_ASK_ACTS> &
  HostActTable<typeof ACCOUNT_ASK_FOLLOWS> &
  HostActTable<Pick<typeof AGENT_ACTS, AccountAsksAgentAct>> &
  HostActTable<Pick<typeof AGENT_FOLLOWS, AccountAsksAgentFollow>>;

export interface AccountAsksComposer extends Composer {
  readonly acts: AccountAsksActs;
  readonly laid: Effect.Effect<void>;
  readonly open: Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
}

interface LiveFollows {
  readonly memories: HeldSlice<MemoriesKey>;
  readonly memoriesMade: MemoriesMade;
  readonly hosts: HeldSlice<string>;
  readonly hostsHold: AccountHeld;
  readonly machines: HeldSlice<string>;
  readonly machinesHold: AccountHeld;
  readonly machineAsks: HeldSlice<string>;
  readonly machineAsksHold: AccountHeld;
  readonly viewChoices: HeldSlice<string>;
  readonly viewChoicesHold: AccountHeld;
  readonly later: HeldSlice<string>;
  readonly laterHold: AccountHeld;
}

interface FetchedReads {
  readonly presence: HeldFetch<string, AppDevicePresence>;
  readonly presenceHold: AccountHeld;
  readonly keys: HeldFetch<AccountWorkspaceKey, AppProviderKeyList>;
  readonly keysFollow: AccountWorkspaceFollow;
  readonly token: HeldFetch<string, AppGitHubToken>;
  readonly tokenHold: AccountHeld;
  readonly commands: HeldFetch<string, AppAllowedCommandList>;
  readonly commandsHold: AccountHeld;
}

function deviceSettled(answer: ChatGptDevicePollAnswerView): boolean {
  return "failure" in answer || answer.outcome !== CHATGPT_DEVICE_LOGIN.PENDING;
}

function geminiPlanMoved(
  since: GeminiPlanPollAnswerView,
  answer: GeminiPlanPollAnswerView,
): boolean {
  return "failure" in answer || "failure" in since || answer.outcome !== since.outcome;
}

function keyListOf(answer: ProviderKeysAnswer): AppProviderKeyList {
  return {
    keys: answer.keys,
    ...(answer.subscriptions === undefined ? undefined : { subscriptions: answer.subscriptions }),
    ...(answer.availableConnections === undefined
      ? undefined
      : { availableConnections: answer.availableConnections }),
    ...(answer.otherWorkspaces === undefined
      ? undefined
      : { otherWorkspaces: answer.otherWorkspaces }),
    ...(answer.workspaceKeys === undefined ? undefined : { workspaceKeys: answer.workspaceKeys }),
  };
}

const KEPT_SENT_WORKSPACES = 10;

const SENT_UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const keptGitHubTokenSchema = Schema.Struct({ token: githubTokenAnswerSchema.fields.token });

function keptAccountRead<Rows>(
  dependencies: Pick<AccountAsksDependencies, "held">,
  read: string,
  schema: Schema.Codec<Rows, unknown>,
): HeldKeeping<string, Rows> {
  return keptAsIs(dependencies.held, {
    read,
    version: 1,
    entries: 1,
    keyOf: (userId: string) => userId,
    schema,
  });
}

function presenceOf(answer: DevicePresenceAnswer, askedAt: number): AppDevicePresence {
  return {
    beats: answer.devices.map(({ deviceId, ageMs }) => ({ deviceId, beatAt: askedAt - ageMs })),
    askedAt,
  };
}

function liveFollows(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<LiveFollows, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, accountId, pool } = dependencies;
    const gate = gateOf(dependencies);

    const memoriesMade: MemoriesMade = new Map();

    const memories = yield* heldMemories({
      seal: ({ workspaceId, managerId }, userId, poll, after) =>
        asked(
          client.liveRead(
            WORKSPACE_MEMORIES_READ,
            { userId, workspaceId, ...(managerId !== undefined && { managerId }) },
            poll ? { after } : undefined,
          ),
        ),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.MEMORIES_FOLLOW),
      held: dependencies.held,
      made: memoriesMade,
    });

    const hosts = yield* heldHosts({
      seal: (userId, poll, after, sync) =>
        asked(client.liveRead(HOSTS_READ, { userId, sync }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.HOSTS_FOLLOW),
      held: dependencies.held,
    });

    const machines = yield* heldMachines({
      seal: (userId, poll, after, sync) =>
        asked(client.liveRead(MACHINES_READ, { userId, sync }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.MACHINES_FOLLOW),
      held: dependencies.held,
    });

    const machineAsks = yield* heldMachineAsks({
      seal: (userId, poll, after, sync) =>
        asked(client.liveRead(MACHINE_ASKS_READ, { userId, sync }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.MACHINE_ASKS_FOLLOW),
    });

    const viewChoices = yield* heldViewChoices({
      seal: (userId, poll, after, sync) =>
        asked(client.liveRead(VIEW_CHOICES_READ, { userId, sync }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.VIEW_CHOICES_FOLLOW),
      held: dependencies.held,
    });

    const later = yield* heldLater({
      seal: (userId, poll, after, sync) =>
        asked(client.liveRead(LATER_READ, { userId, sync }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.LATER_FOLLOW),
      held: dependencies.held,
    });

    return {
      memories,
      memoriesMade,
      hosts,
      hostsHold: yield* accountHeld(hosts, accountId),
      machines,
      machinesHold: yield* accountHeld(machines, accountId),
      machineAsks,
      machineAsksHold: yield* accountHeld(machineAsks, accountId),
      viewChoices,
      viewChoicesHold: yield* accountHeld(viewChoices, accountId),
      later,
      laterHold: yield* accountHeld(later, accountId),
    };
  });
}

function fetchedPresence(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<HeldFetch<string, AppDevicePresence>, never, Scope.Scope> {
  const { client, kernel, focus, accountId } = dependencies;

  return heldFetch<typeof LIVE_READ.DEVICE_PRESENCE, string>({
    slice: LIVE_READ.DEVICE_PRESENCE,
    kept: ephemeral(NOT_KEPT.MOMENT),
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: gateOf(dependencies),
    focus,
    every: Duration.millis(MAC_PRESENCE.POLL_MS),
    fetch: (userId, held) =>
      Effect.gen(function* () {
        if (userId !== accountId()) return Option.none();
        const answer = yield* asked(client.devicePresence());
        const askedAt = yield* Clock.currentTimeMillis;

        if (!("failure" in answer)) return Option.some(presenceOf(answer, askedAt));

        return held === undefined
          ? Option.none()
          : Option.some({ beats: held.beats, askedAt, stale: true as const });
      }),
    tell: liveTold(kernel.emit, AGENT_FOLLOWS.HOSTS_PRESENCE_FOLLOW),
  });
}

function sentLists(dependencies: AccountAsksDependencies, asked: Asked) {
  const { client, accountId } = dependencies;

  const store = keptAsIs(dependencies.held, {
    read: "sent",
    version: 1,
    entries: KEPT_SENT_WORKSPACES,
    keyOf: ({ userId, workspaceId }: AccountWorkspaceKey) => `${userId}/${workspaceId}`,
    schema: sentListedSchema.fields.messages,
  });

  const keeping = "ephemeral" in store ? undefined : store;

  return Effect.fnUntraced(function* ({ workspaceId, kept }: SentListParams) {
    const userId = accountId();
    const key = userId === undefined ? undefined : new AccountWorkspaceKey({ userId, workspaceId });

    if (kept === true) {
      const messages =
        key === undefined ? undefined : yield* keeping?.loaded(key) ?? Effect.undefined;

      return messages === undefined || accountId() !== userId ? SENT_UNANSWERED : { messages };
    }

    const answer = yield* asked(client.listSent({ workspaceId }));

    if (!("failure" in answer) && key !== undefined && accountId() === userId) {
      yield* keeping?.keep(key, answer.messages) ?? Effect.void;
    }

    return answer;
  });
}

function fetchedReads(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<FetchedReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, focus, accountId } = dependencies;
    const gate = gateOf(dependencies);
    const presence = yield* fetchedPresence(dependencies, asked);

    const keysTold = toldReads<typeof LIVE_READ.PROVIDER_KEYS, AccountWorkspaceKey>({
      slice: LIVE_READ.PROVIDER_KEYS,
      empty: NO_KEYS_HELD,
      path: ({ userId, workspaceId }) => [userId, workspaceId],
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.PROVIDER_KEYS_FOLLOW),
    });

    const keys = yield* heldFetch<typeof LIVE_READ.PROVIDER_KEYS, AccountWorkspaceKey>({
      slice: LIVE_READ.PROVIDER_KEYS,
      kept: keptProviderKeys(dependencies.held),
      empty: NO_KEYS_HELD,
      path: ({ userId, workspaceId }) => [userId, workspaceId],
      gate,
      focus,
      fetch: ({ userId, workspaceId }, held) =>
        userId === accountId()
          ? Effect.gen(function* (): Effect.fn.Return<
              Option.Option<AppProviderKeyList>,
              FailureFacts
            > {
              const answer = yield* asked(client.readProviderKeys(workspaceId));

              if ("failure" in answer) return yield* unfetched(answer.cause);
              const list = keyListOf(answer);
              const moved = held !== undefined && JSON.stringify(held) !== JSON.stringify(list);

              if (moved) yield* dependencies.modelsMoved;

              return Option.some(list);
            })
          : Effect.succeed(Option.none()),
      tell: yield* besidePoolByInnerKey(dependencies.pool, PROVIDER_KEYS_KIND, keysTold.tell),
    });

    const tokenTold = toldReads<typeof LIVE_READ.GITHUB_TOKEN, string>({
      slice: LIVE_READ.GITHUB_TOKEN,
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.GITHUB_TOKEN_FOLLOW),
    });

    const token = yield* heldFetch<typeof LIVE_READ.GITHUB_TOKEN, string>({
      slice: LIVE_READ.GITHUB_TOKEN,
      kept: keptAccountRead(dependencies, "githubToken", keptGitHubTokenSchema),
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate,
      focus,
      fetch: (userId) =>
        userId === accountId()
          ? Effect.map(asked(client.readGitHubToken()), (answer) =>
              "failure" in answer ? Option.none() : Option.some({ token: answer.token }),
            )
          : Effect.succeed(Option.none()),
      tell: yield* besidePool(dependencies.pool, GITHUB_TOKEN_KIND, tokenTold.tell),
    });

    const commandsTold = toldReads<typeof LIVE_READ.ALLOWED_COMMANDS, string>({
      slice: LIVE_READ.ALLOWED_COMMANDS,
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.ALLOWED_COMMANDS_FOLLOW),
    });

    const commands = yield* heldFetch<typeof LIVE_READ.ALLOWED_COMMANDS, string>({
      slice: LIVE_READ.ALLOWED_COMMANDS,
      kept: keptAccountRead(dependencies, "allowedCommands", allowedCommandsAnswerSchema),
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate,
      focus,
      fetch: (userId) =>
        userId === accountId()
          ? Effect.flatMap(asked(client.readAllowedCommands()), (answer) =>
              "failure" in answer
                ? unfetched(answer.cause)
                : Effect.succeed(Option.some({ commands: answer.commands })),
            )
          : Effect.succeed(Option.none()),
      tell: yield* besidePool(dependencies.pool, ALLOWED_COMMANDS_KIND, commandsTold.tell),
    });

    return {
      presence,
      presenceHold: yield* accountHeld(presence, accountId),
      commands: { ...commands, live: commandsTold.live },
      commandsHold: yield* accountHeld(commands, accountId),
      keys,
      keysFollow: accountWorkspaceFollow({ ...keys, live: keysTold.live }, accountId),
      token: { ...token, live: tokenTold.live },
      tokenHold: yield* accountHeld(token, accountId),
    };
  });
}

function writesAnswered(
  dependencies: AccountAsksDependencies,
  { keys, token }: Pick<FetchedReads, "keys" | "token">,
) {
  const keysAnswered = (userId: string, workspaceId: string, answer: ProviderKeysAnswer) =>
    Effect.andThen(
      keys.answered(new AccountWorkspaceKey({ userId, workspaceId }), keyListOf(answer)),
      dependencies.modelsMoved,
    );

  return {
    keysWritten: <Params extends { readonly workspaceId: string }>(
      params: Params,
      write: (sent: Params) => Effect.Effect<ProviderKeysAnswerView>,
    ) =>
      Effect.gen(function* () {
        const sentFor = dependencies.accountId();

        if (sentFor === undefined) return SIGNED_OUT_SINCE;

        const answer = yield* write(params);

        if ("keys" in answer && dependencies.accountId() === sentFor) {
          yield* keysAnswered(sentFor, params.workspaceId, answer);
        }

        return dependencies.accountId() === sentFor ? answer : SIGNED_OUT_SINCE;
      }),
    deviceAnswered: <A extends ChatGptDevicePollAnswerView | GeminiPlanPollAnswerView>(
      workspaceId: string,
      answer: A,
    ) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        if (userId !== undefined && "keys" in answer)
          yield* keysAnswered(userId, workspaceId, answer.keys);

        return answer;
      }),
    tokenWritten: (write: Effect.Effect<GitHubTokenAnswerView>) =>
      Effect.gen(function* () {
        const sentFor = dependencies.accountId();

        if (sentFor === undefined) return SIGNED_OUT_SINCE;

        const answer = yield* write;

        if (dependencies.accountId() !== sentFor) return SIGNED_OUT_SINCE;

        if (!("failure" in answer)) {
          yield* dependencies.repositoriesMoved;
          yield* token.answered(sentFor, { token: answer.token });
        }

        return answer;
      }),
  };
}

const SIGNED_OUT_SINCE = gateClosed(GATE_CLOSED_BY.NO_ACCOUNT);

function atOnce(dependencies: Pick<AccountAsksDependencies, "pool" | "accountId">) {
  return <Row extends object, Change, Input, Answer>(
    declaration: WriteDeclaration<Row, Change, Input, Answer>,
    elsewhere: Answer,
  ) => {
    const held = heldToAccount(declaration, dependencies.accountId, elsewhere);

    return (input: Input): Effect.Effect<Answer> =>
      Effect.suspend(() =>
        dependencies.pool.write(held, { input, accountId: dependencies.accountId() }),
      );
  };
}

function memorySaved(
  dependencies: AccountAsksDependencies,
  made: MemoriesMade,
  save: MemorySaveParams,
): MemorySave {
  if (save.replaces !== undefined || looksLikeCredential(save.text) || !gateOf(dependencies)()) {
    return { save, drawn: undefined };
  }

  const { kernel } = dependencies;
  const drawn = memoryDrawn(save, kernel.createId(), dependencies.member(), kernel.now());

  made.set(drawn.id, new MemoriesKey({ workspaceId: save.workspaceId, managerId: save.managerId }));

  return { save, drawn };
}

function retriedFor(
  accountId: () => string | undefined,
  read: Pick<HeldFetch<string, unknown>, "retry">,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const userId = accountId();

    return userId === undefined ? Effect.void : read.retry(userId);
  });
}

function actsOf(
  dependencies: AccountAsksDependencies,
  asked: Asked,
  {
    memories,
    memoriesMade,
    hosts,
    hostsHold,
    machines,
    machinesHold,
    machineAsks,
    machineAsksHold,
    viewChoices,
    viewChoicesHold,
    later,
    laterHold,
  }: LiveFollows,
  fetched: FetchedReads,
): AccountAsksActs {
  const { client, pool } = dependencies;

  const { keysWritten, deviceAnswered, tokenWritten } = writesAnswered(dependencies, fetched);

  const instantly = atOnce(dependencies);
  const loginsIn = new Map<string, string>();

  const loginStarted = (
    answer: ChatGptDeviceStartAnswerView | GeminiPlanStartAnswerView,
    workspaceId: string,
  ) =>
    Effect.sync(() => {
      if ("loginId" in answer) loginsIn.set(answer.loginId, workspaceId);
    });

  const loginAnswered = <A extends ChatGptDevicePollAnswerView | GeminiPlanPollAnswerView>(
    loginId: string,
    answer: A,
  ) => {
    const workspaceId = loginsIn.get(loginId);

    return workspaceId === undefined ? Effect.succeed(answer) : deviceAnswered(workspaceId, answer);
  };

  const spendResetCredit = client.useResetCredit.bind(client);

  const keySave = (save: ProviderKeySaveParams) =>
    keysWritten(save, (sent) => asked(client.saveProviderKey(sent)));

  const savePastedKey = instantly(providerKeySaved(keySave, dependencies.kernel), SIGNED_OUT_SINCE);

  const keyRemove = (removal: ProviderKeyRemoveParams) =>
    keysWritten(removal, (sent) => asked(client.removeProviderKey(sent)));

  const reorder = (order: SubscriptionOrderParams) =>
    keysWritten(order, (sent) => asked(client.reorderSubscriptions(sent)));

  const rename = (label: SubscriptionLabelParams) =>
    keysWritten(label, (sent) => asked(client.renameSubscription(sent)));

  const setForAgents = (turn: ProviderKeyForAgentsParams) =>
    keysWritten(turn, (sent) => asked(client.setProviderKeyForAgents(sent)));

  const tokenSave = (save: GitHubTokenSaveParams) =>
    tokenWritten(asked(client.saveGitHubToken(save)));

  const tokenRemove = () => tokenWritten(asked(client.removeGitHubToken()));

  const soundAddNow = instantly(
    soundAdded((sent) => asked(client.addSound(sent)), dependencies.preferenceRows),
    SIGNED_OUT_SINCE,
  );

  const soundAdd = (add: SoundAddParams) =>
    Effect.suspend(() => soundAddNow({ add, drawnId: dependencies.kernel.createId() }));

  return {
    PROVIDER_KEYS_SAVE: (save) =>
      "sourceWorkspaceId" in save
        ? keysWritten(save, (sent) => asked(client.copyProviderKeys(sent)))
        : savePastedKey(save),
    PROVIDER_KEYS_REMOVE: instantly(providerKeyRemoved(keyRemove), SIGNED_OUT_SINCE),
    PROVIDER_KEYS_USE_RESET_CREDIT: (spend) =>
      keysWritten(spend, (sent) => asked(spendResetCredit(sent))),
    PROVIDER_KEYS_REFRESH_USAGE: (refresh) =>
      keysWritten(refresh, (sent) => asked(client.refreshPlanUsage(sent))),
    SUBSCRIPTION_RENAME: instantly(subscriptionRenamed(rename), SIGNED_OUT_SINCE),
    SUBSCRIPTION_STOP_AT: (stopAt) =>
      keysWritten(stopAt, (sent) => asked(client.setSubscriptionStopAt(sent))),
    PROVIDER_KEY_FOR_AGENTS: instantly(providerKeyForAgentsSet(setForAgents), SIGNED_OUT_SINCE),
    SUBSCRIPTIONS_REORDER: instantly(subscriptionsReordered(reorder), SIGNED_OUT_SINCE),
    CHATGPT_DEVICE_START: (start) =>
      Effect.tap(asked(client.startChatGptDeviceLogin(start)), (answer) =>
        loginStarted(answer, start.workspaceId),
      ),
    CHATGPT_DEVICE_WAIT: ({ loginId, intervalSeconds }) => {
      const interval = Duration.seconds(intervalSeconds);
      const poll = Effect.suspend(() => asked(client.pollChatGptDeviceLogin({ loginId })));

      return Effect.andThen(
        Effect.sleep(interval),
        Effect.repeat(poll, { schedule: Schedule.spaced(interval), until: deviceSettled }),
      ).pipe(Effect.flatMap((answer) => loginAnswered(loginId, answer)));
    },
    CHATGPT_DEVICE_CANCEL: (login) =>
      Effect.flatMap(asked(client.cancelChatGptDeviceLogin(login)), (answer) =>
        loginAnswered(login.loginId, answer),
      ),
    GEMINI_PLAN_START: (start) =>
      Effect.tap(asked(client.startGeminiPlanLogin(start)), (answer) =>
        loginStarted(answer, start.workspaceId),
      ),
    GEMINI_PLAN_WAIT: ({ loginId, intervalSeconds, since }) => {
      const interval = Duration.seconds(intervalSeconds);
      const poll = Effect.suspend(() => asked(client.pollGeminiPlanLogin({ loginId })));
      const drawn: GeminiPlanPollAnswerView = { outcome: since };

      return Effect.andThen(
        Effect.sleep(interval),
        Effect.repeat(poll, {
          schedule: Schedule.spaced(interval),
          until: (answer) => geminiPlanMoved(drawn, answer),
        }),
      ).pipe(Effect.flatMap((answer) => loginAnswered(loginId, answer)));
    },
    GEMINI_PLAN_CODE: (code) =>
      Effect.flatMap(asked(client.sendGeminiPlanLoginCode(code)), (answer) =>
        loginAnswered(code.loginId, answer),
      ),
    GEMINI_PLAN_CANCEL: (login) =>
      Effect.flatMap(asked(client.cancelGeminiPlanLogin(login)), (answer) =>
        loginAnswered(login.loginId, answer),
      ),
    GITHUB_TOKEN_SAVE: instantly(
      githubTokenSaved(tokenSave, dependencies.kernel),
      SIGNED_OUT_SINCE,
    ),
    GITHUB_TOKEN_REMOVE: instantly(githubTokenRemoved(tokenRemove), SIGNED_OUT_SINCE),
    MEMORIES_FORGET: declaredWrite(
      pool,
      memoryForget((forget) => asked(client.forgetMemory(forget))),
    ),
    MEMORIES_SAVE: declaredWrite(
      pool,
      memorySave((save) => asked(client.saveMemory(save)), { pool, made: memoriesMade }),
      { read: (save) => Effect.sync(() => memorySaved(dependencies, memoriesMade, save)) },
    ),
    SLACK_CONFIG_TOKEN_READ: (read) => asked(client.readSlackConfigToken(read)),
    SLACK_CONFIG_TOKEN_SAVE: (save) => asked(client.saveSlackConfigToken(save)),
    SLACK_CONFIG_TOKEN_REMOVE: (removal) => asked(client.removeSlackConfigToken(removal)),
    SENT_LIST: sentLists(dependencies, asked),
    SLACK_MANAGER_APP_LIST: (read) => asked(client.listSlackManagerApps(read)),
    SLACK_MANAGER_APP_INSTALL_URL: (install) => asked(client.slackManagerAppInstallUrl(install)),
    SLACK_MANAGER_APP_RENAME: (rename) => asked(client.renameSlackManagerApp(rename)),
    SLACK_MEMBER_TOKEN_READ: (read) => asked(client.readSlackMemberToken(read)),
    SLACK_MEMBER_TOKEN_CONNECT: (connect) => asked(client.connectSlackMemberToken(connect)),
    SLACK_MEMBER_TOKEN_DISCONNECT: (removal) => asked(client.disconnectSlackMemberToken(removal)),
    SOUND_READ: (read) => asked(client.readSound(read)),
    SOUND_ADD: soundAdd,
    SOUND_RENAME: declaredWrite(
      pool,
      soundRenamed((rename) => asked(client.renameSound(rename)), dependencies.preferenceRows),
    ),
    SOUND_REMOVE: (removal) => asked(client.removeSound(removal)),
    VIEW_CHOICE_WRITE: declaredWrite(
      pool,
      viewChoiceWritten((write) => asked(client.writeViewChoice(write))),
      { read: (write) => Effect.succeed(viewChoiceOverRow(pool, write)) },
    ),
    VIEW_CHOICES_FOLLOW: {
      hold: () => viewChoicesHold.hold,
      live: () => accountLive(viewChoices, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, viewChoices),
    },
    LATER_PUT: declaredWrite(
      pool,
      laterPut(pool, (put, key) => asked(client.putLater(put, key))),
      {
        read: (put) =>
          laterSaved(
            { pool, createId: dependencies.kernel.createId, now: dependencies.kernel.now },
            put,
          ),
      },
    ),
    LATER_CHANGE: declaredWrite(
      pool,
      laterChanged(
        (change, key) => asked(client.changeLater(change, key)),
        dependencies.kernel.now,
      ),
    ),
    LATER_REMOVE: declaredWrite(
      pool,
      laterRemoved((removal, key) => asked(client.removeLater(removal, key))),
    ),
    LATER_FOLLOW: {
      hold: () => laterHold.hold,
      live: () => accountLive(later, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, later),
    },
    SOUND_CHOOSE: declaredWrite(
      pool,
      soundChosen((choice) => asked(client.chooseSound(choice)), dependencies.preferenceRows),
    ),
    DICTATION_TRANSCRIBE: (clip) => asked(client.transcribeDictation(clip)),
    VOICE_OPEN: (offer) => asked(client.openVoiceSession(offer)),
    ACCOUNT_ACTIVE: () => Effect.asVoid(asked(client.markActive())),
    PUSH_DEVICE_REGISTER: (device) => asked(client.registerPushDevice(device)),
    PUSH_DEVICE_UNREGISTER: (device) => asked(client.unregisterPushDevice(device)),
    PUSH_DEVICE_STATUS: (device) => asked(client.pushDeviceStatus(device)),
    PUSH_DEVICE_NOTIFY: (choice) => asked(client.setPushDeviceNotify(choice)),
    LIVE_ACTIVITY_START_TOKEN: (token) => asked(client.registerLiveActivityStartToken(token)),
    LIVE_ACTIVITY_TOKEN: (token) => asked(client.registerLiveActivityToken(token)),
    LIVE_ACTIVITY_ENDED: (phone) => asked(client.endLiveActivity(phone)),
    HOSTS_REMOVE: declaredWrite(
      pool,
      hostRemove((id) => asked(client.removeHost(id))),
      { read: ({ id }) => Effect.succeed(id) },
    ),
    MACHINES_CHANGE: declaredWrite(
      pool,
      machineChange((change) => asked(client.changeMachine(change))),
    ),
    MACHINES_REMOVE: declaredWrite(
      pool,
      machineRemove((id) => asked(client.removeMachine(id))),
      { read: ({ id }) => Effect.succeed(id) },
    ),
    MACHINE_ASK_ANSWER: declaredWrite(
      pool,
      machineAskAnswered((answer) => asked(client.answerMachineAsk(answer))),
    ),
    MACHINE_ASKS_FOLLOW: {
      hold: () => machineAsksHold.hold,
      live: () => accountLive(machineAsks, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, machineAsks),
    },
    MACHINES_FOLLOW: {
      hold: () => machinesHold.hold,
      live: () => accountLive(machines, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, machines),
    },
    HOSTS_ALLOWED_APPS: () => asked(client.machineAllowedApps()),
    HOSTS_APP_ICON: ({ app }) => asked(client.macAppIcon(app)),
    HOSTS_PAIRING_READ: ({ code }) => asked(client.readHostPairing(code)),
    HOSTS_PAIRING_APPROVE: ({ code }) => asked(client.approveHostPairing(code)),
    HOSTS_PAIRING_DENY: ({ code }) => asked(client.denyHostPairing(code)),
    HOSTS_FOLLOW: {
      hold: () => hostsHold.hold,
      live: () => accountLive(hosts, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, hosts),
    },
    HOSTS_PRESENCE_FOLLOW: {
      hold: () => fetched.presenceHold.hold,
      live: () => accountLive(fetched.presence, dependencies.accountId),
      retry: () => fetched.presence.wake(() => true),
    },
    PROVIDER_KEYS_FOLLOW: fetched.keysFollow,
    GITHUB_TOKEN_FOLLOW: {
      hold: () => fetched.tokenHold.hold,
      live: () => accountLive(fetched.token, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, fetched.token),
    },
    ALLOWED_COMMANDS_FOLLOW: {
      hold: () => fetched.commandsHold.hold,
      live: () => accountLive(fetched.commands, dependencies.accountId),
      retry: () => retriedFor(dependencies.accountId, fetched.commands),
    },
    MEMORIES_FOLLOW: {
      hold: ({ workspaceId, managerId }) =>
        memories.hold(new MemoriesKey({ workspaceId, managerId })),
      live: ({ workspaceId, managerId }) =>
        memories.live(new MemoriesKey({ workspaceId, managerId })),
      retry: ({ workspaceId, managerId }) =>
        memories.retry(new MemoriesKey({ workspaceId, managerId })),
    },
  };
}

export function composeAccountAsks(
  dependencies: AccountAsksDependencies,
): Effect.Effect<AccountAsksComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const asked = askedOf(dependencies, yield* HttpClient.HttpClient);
    const follows = yield* liveFollows(dependencies, asked);
    const fetched = yield* fetchedReads(dependencies, asked);

    const {
      memories,
      hosts,
      hostsHold,
      machines,
      machinesHold,
      machineAsks,
      machineAsksHold,
      viewChoices,
      viewChoicesHold,
      later,
      laterHold,
    } = follows;

    const { presence, presenceHold, keys, keysFollow, token, tokenHold, commands, commandsHold } =
      fetched;

    return {
      methods: {},
      acts: actsOf(dependencies, asked, follows, fetched),
      lifetime: Effect.void,
      laid: viewChoicesHold.open,
      open: Effect.gen(function* () {
        yield* memories.open;
        yield* presenceHold.open;
        yield* hostsHold.open;
        yield* machinesHold.open;
        yield* machineAsksHold.open;
        yield* keysFollow.open;
        yield* tokenHold.open;
        yield* commandsHold.open;
        yield* laterHold.open;
      }),
      reset: Effect.gen(function* () {
        yield* memories.end;
        yield* hosts.end;
        yield* machines.end;
        yield* machineAsks.end;
        yield* viewChoices.end;
        yield* later.end;
        yield* presence.end;
        yield* keys.end;
        yield* token.end;
        yield* commands.end;
      }),
    };
  });
}
