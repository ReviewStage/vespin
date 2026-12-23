import type { HostedAgentClient } from "@repo/features";
import {
  ALLOWED_COMMANDS_WRITE_FAILURE,
  type AllowedCommandsWriteAnswerView,
  type AllowedCommandWriteParams,
  type ChatGptDevicePollAnswerView,
  type ChatGptDeviceStartAnswerView,
  type GeminiPlanPollAnswerView,
  type GeminiPlanStartAnswerView,
  type GitHubTokenAnswerView,
  type GitHubTokenSaveParams,
  type MemorySaveParams,
  type ProviderKeyRemoveParams,
  type ProviderKeySaveParams,
  type ProviderKeysAnswerView,
  type SoundAddParams,
  type SubscriptionLabelParams,
  type SubscriptionOrderParams,
} from "@repo/features/agent-view";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { samePrefix } from "@repo/features/allowed-command-model";
import { allowedCommandsAnswerSchema } from "@repo/features/allowed-command-wire";
import { COMPOSER_DRAFTS_READ } from "@repo/features/composer-draft-live";
import { looksLikeCredential } from "@repo/features/credential-shape";
import { type FailureFacts, GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { githubTokenAnswerSchema } from "@repo/features/github-token-wire";
import { HOSTS_READ } from "@repo/features/host-live";
import type { DevicePresenceAnswer } from "@repo/features/host-wire";
import { LATER_READ } from "@repo/features/later-live";
import type { LIVE_READ } from "@repo/features/live-wire";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import { MACHINES_READ } from "@repo/features/machine-live";
import { WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { CHATGPT_DEVICE_LOGIN, type ProviderKeysAnswer } from "@repo/features/provider-key-wire";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import { GATEWAY_METHOD } from "@repo/gateway";
import {
  declaredWrite,
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  type WriteDeclaration,
} from "@repo/sync";
import {
  Clock,
  Duration,
  Effect,
  FiberHandle,
  Option,
  Schedule,
  Schema,
  type Scope,
  Semaphore,
  Stream,
} from "effect";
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
  type AppAllowedCommandList,
  type AppDevicePresence,
  type AppGitHubToken,
  type AppProviderKeyList,
  NO_KEYS_HELD,
} from "./app-state.js";
import type { Composer } from "./composer.js";
import { heldComposerDrafts } from "./composer-drafts-follow.js";
import {
  type ACCOUNT_ASK_ACTS,
  ACCOUNT_ASK_FOLLOWS,
  type AGENT_ACTS,
  AGENT_FOLLOWS,
} from "./contract/index.js";
import { besidePool } from "./fetch-beside.js";
import {
  type AccountHeld,
  accountHeld,
  type HeldFetch,
  heldFetch,
  unfetched,
} from "./held-fetch.js";
import { type HeldKeeping, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import { heldHosts, hostRemove } from "./hosts-follow.js";
import { heldLater, laterChanged, laterPut, laterRemoved } from "./later-follow.js";
import type { HeldSlice } from "./live-collection.js";
import { heldMachineAsks } from "./machine-asks-follow.js";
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
import { type WorkspaceKeys, workspaceKeys } from "./provider-keys-workspaces.js";
import {
  ALLOWED_COMMANDS_KIND,
  allowedCommandWritten,
  GITHUB_TOKEN_KIND,
  githubTokenRemoved,
  githubTokenSaved,
  heldToAccount,
  PROVIDER_KEYS_KIND,
  providerKeyRemoved,
  providerKeySaved,
  subscriptionRenamed,
  subscriptionsReordered,
} from "./settings-writes.js";
import { heldViewChoices, viewChoiceWritten } from "./view-choices-follow.js";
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
  | "removeProviderKey"
  | "setProviderKeyForAgents"
  | "useResetCredit"
  | "refreshPlanUsage"
  | "renameSubscription"
  | "setSubscriptionStopAt"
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
  | "addAllowedCommand"
  | "editAllowedCommand"
  | "removeAllowedCommand"
  | "saveGitHubToken"
  | "removeGitHubToken"
  | "readSlackConfigToken"
  | "saveSlackConfigToken"
  | "removeSlackConfigToken"
  | "listSlackManagerApps"
  | "listSent"
  | "createSlackManagerApp"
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
  | "putComposerDraft"
  | "removeComposerDraft"
  | "readComposerDraftFile"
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

interface KeysWorkspace {
  readonly shown: () => Effect.Effect<string | undefined>;
  readonly moved: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
}

const HOME_KEYS: KeysWorkspace["shown"] = () => Effect.succeed(undefined);

function keysWorkspaceOf(
  dependencies: Pick<AccountAsksDependencies, "keysWorkspace">,
): KeysWorkspace["shown"] {
  return dependencies.keysWorkspace?.shown ?? HOME_KEYS;
}

function inWorkspace<Params extends { readonly workspaceId?: string }>(
  params: Params,
  workspaceId: string | undefined,
): Params {
  return params.workspaceId !== undefined || workspaceId === undefined
    ? params
    : { ...params, workspaceId };
}

const NO_PREFERENCE_ROWS: PreferenceRows = { shown: () => [], held: () => [] };

function preferenceRowsOf(dependencies: AccountAsksDependencies): PreferenceRows {
  return dependencies.preferenceRows ?? NO_PREFERENCE_ROWS;
}

export interface AccountAsksDependencies extends AccountGateDependencies {
  readonly kernel: Pick<HostKernel, "emit" | "now" | "createId"> &
    AccountGateDependencies["kernel"];
  readonly client: AccountAsksClient;
  readonly accountId: () => string | undefined;
  readonly preferenceRows?: PreferenceRows | undefined;
  readonly focus: WindowFocus;
  readonly pool: EntityPool;
  readonly modelsMoved: Effect.Effect<void>;
  readonly repositoriesMoved?: Effect.Effect<void>;
  readonly keysWorkspace?: KeysWorkspace | undefined;
  readonly held?: HeldKeptStore | undefined;
  readonly member?:
    | (() => { readonly userId: string; readonly name: string } | undefined)
    | undefined;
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
  readonly composerDrafts: HeldSlice<string>;
  readonly composerDraftsHold: AccountHeld;
}

interface FetchedReads {
  readonly presence: HeldFetch<string, AppDevicePresence>;
  readonly presenceHold: AccountHeld;
  readonly keys: HeldFetch<string, AppProviderKeyList>;
  readonly keysHold: AccountHeld;
  readonly keysAt: KeysAt;
  readonly byWorkspace: WorkspaceKeys;
  readonly token: HeldFetch<string, AppGitHubToken>;
  readonly tokenHold: AccountHeld;
  readonly commands: HeldFetch<string, AppAllowedCommandList>;
  readonly commandsHold: AccountHeld;
}

interface KeysAt {
  asking: string | undefined;
  waiting: boolean;
  laid: { readonly userId: string; readonly workspaceId: string | undefined } | undefined;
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
  return answer.subscriptions === undefined
    ? { keys: answer.keys }
    : { keys: answer.keys, subscriptions: answer.subscriptions };
}

const keptGitHubTokenSchema = Schema.Struct({ token: githubTokenAnswerSchema.fields.token });

function keptAccountRead<Rows, Kept>(
  dependencies: Pick<AccountAsksDependencies, "held">,
  read: string,
  schema: Schema.Codec<Kept, unknown>,
  keptOf: (rows: Rows) => Kept,
  rowsOf: (kept: Kept) => Rows,
): HeldKeeping<string, Rows> {
  const store = dependencies.held;

  return store === undefined
    ? NOT_STORED
    : keptHeld(store, {
        read,
        version: 1,
        entries: 1,
        keyOf: (userId: string) => userId,
        schema,
        keptOf,
        rowsOf,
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
      seal: (userId, poll, after) =>
        asked(client.liveRead(HOSTS_READ, { userId }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.HOSTS_FOLLOW),
      held: dependencies.held,
    });

    const machines = yield* heldMachines({
      seal: (userId, poll, after) =>
        asked(client.liveRead(MACHINES_READ, { userId }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.MACHINES_FOLLOW),
      held: dependencies.held,
    });

    const machineAsks = yield* heldMachineAsks({
      seal: (userId, poll, after) =>
        asked(client.liveRead(MACHINE_ASKS_READ, { userId }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, AGENT_FOLLOWS.MACHINE_ASKS_FOLLOW),
    });

    const viewChoices = yield* heldViewChoices({
      seal: (userId, poll, after) =>
        asked(client.liveRead(VIEW_CHOICES_READ, { userId }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.VIEW_CHOICES_FOLLOW),
      held: dependencies.held,
    });

    const later = yield* heldLater({
      seal: (userId, poll, after) =>
        asked(client.liveRead(LATER_READ, { userId }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.LATER_FOLLOW),
      held: dependencies.held,
    });

    const composerDrafts = yield* heldComposerDrafts({
      seal: (userId, poll, after) =>
        asked(client.liveRead(COMPOSER_DRAFTS_READ, { userId }, poll ? { after } : undefined)),
      accountId,
      gate,
      pool,
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.COMPOSER_DRAFTS_FOLLOW),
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
      composerDrafts,
      composerDraftsHold: yield* accountHeld(composerDrafts, accountId),
    };
  });
}

function fetchedPresence(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<HeldFetch<string, AppDevicePresence>, never, Scope.Scope> {
  const { client, kernel, focus, accountId } = dependencies;

  return heldFetch<typeof LIVE_READ.DEVICE_PRESENCE, string>({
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

function fetchedReads(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<FetchedReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, focus, accountId } = dependencies;
    const gate = gateOf(dependencies);
    const presence = yield* fetchedPresence(dependencies, asked);
    const shown = keysWorkspaceOf(dependencies);
    const keysWorkspace = dependencies.keysWorkspace;

    const byWorkspace = workspaceKeys({
      shown,
      waits: keysWorkspace !== undefined,
      held: dependencies.held,
    });

    const keysAt: KeysAt = { asking: undefined, waiting: false, laid: undefined };
    const movesScope = yield* Effect.scope;

    const keys = yield* heldFetch<typeof LIVE_READ.PROVIDER_KEYS, string>({
      kept: NOT_STORED,
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate,
      focus,
      fetch: (userId, held) =>
        userId === accountId()
          ? Effect.gen(function* (): Effect.fn.Return<
              Option.Option<AppProviderKeyList>,
              FailureFacts
            > {
              keysAt.waiting = true;
              const workspaceId = yield* byWorkspace.told;
              keysAt.waiting = false;
              keysAt.asking = workspaceId;

              if (held === undefined) {
                const kept = yield* byWorkspace.listed(userId, workspaceId);

                if (kept !== undefined) yield* keys.shown(userId, kept, false);
              }

              const answer = yield* asked(client.readProviderKeys(workspaceId));

              if ("failure" in answer) return yield* unfetched(answer.cause);
              const list = keyListOf(answer);
              yield* byWorkspace.keep(userId, workspaceId, list);
              keysAt.laid = { userId, workspaceId };
              const moved = held !== undefined && JSON.stringify(held) !== JSON.stringify(list);

              if (moved) yield* dependencies.modelsMoved;

              return Option.some(list);
            }).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  keysAt.waiting = false;
                  keysAt.asking = undefined;
                }),
              ),
            )
          : Effect.succeed(Option.none()),
      tell: yield* besidePool(
        dependencies.pool,
        PROVIDER_KEYS_KIND,
        liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.PROVIDER_KEYS_FOLLOW),
      ),
    });

    const workspaceMoved = Effect.gen(function* () {
      const userId = accountId();
      const next = yield* shown();

      if (userId === undefined || next === undefined) return;
      const laid = keysAt.laid;

      if (laid?.userId !== userId || laid.workspaceId !== next) {
        const read = yield* byWorkspace.listed(userId, next);
        const overtakes = keysAt.asking !== undefined && keysAt.asking !== next;
        yield* keys.shown(userId, read, overtakes);
        keysAt.laid = { userId, workspaceId: next };
        yield* dependencies.modelsMoved;
      }

      const delivers = keysAt.waiting || keysAt.asking === next;
      byWorkspace.heard();

      if (!delivers) yield* Effect.forkIn(retriedFor(accountId, keys), movesScope);
    });

    if (keysWorkspace !== undefined) {
      yield* Effect.forkScoped(
        Effect.scoped(
          Effect.flatMap(keysWorkspace.moved, (moves) =>
            Stream.runForEach(moves, () => workspaceMoved),
          ),
        ),
      );
    }

    const token = yield* heldFetch<typeof LIVE_READ.GITHUB_TOKEN, string>({
      kept: keptAccountRead(
        dependencies,
        "githubToken",
        keptGitHubTokenSchema,
        (held: AppGitHubToken) => held,
        (kept): AppGitHubToken => kept,
      ),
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
      tell: yield* besidePool(
        dependencies.pool,
        GITHUB_TOKEN_KIND,
        liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.GITHUB_TOKEN_FOLLOW),
      ),
    });

    const commands = yield* heldFetch<typeof LIVE_READ.ALLOWED_COMMANDS, string>({
      kept: keptAccountRead(
        dependencies,
        "allowedCommands",
        allowedCommandsAnswerSchema,
        (list: AppAllowedCommandList) => list,
        (kept): AppAllowedCommandList => kept,
      ),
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
      tell: yield* besidePool(
        dependencies.pool,
        ALLOWED_COMMANDS_KIND,
        liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.ALLOWED_COMMANDS_FOLLOW),
      ),
    });

    return {
      presence,
      presenceHold: yield* accountHeld(presence, accountId),
      commands,
      commandsHold: yield* accountHeld(commands, accountId),
      keys,
      keysHold: yield* accountHeld(keys, accountId),
      keysAt,
      byWorkspace,
      token,
      tokenHold: yield* accountHeld(token, accountId),
    };
  });
}

function writesAnswered(
  dependencies: AccountAsksDependencies,
  {
    keys,
    keysAt,
    byWorkspace,
    token,
    commands,
  }: Pick<FetchedReads, "keys" | "keysAt" | "byWorkspace" | "token" | "commands">,
) {
  const shown = keysWorkspaceOf(dependencies);

  const keysAnswered = (sentFor: string | undefined, answer: ProviderKeysAnswerView) =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();

      if (userId === undefined || !("keys" in answer)) return Effect.void;
      const list = keyListOf(answer);

      return Effect.andThen(
        byWorkspace.keep(userId, sentFor, list),
        Effect.flatMap(shown(), (workspaceId) =>
          workspaceId === sentFor
            ? Effect.andThen(
                Effect.andThen(
                  Effect.sync(() => {
                    keysAt.laid = { userId, workspaceId: sentFor };
                  }),
                  keys.answered(userId, list),
                ),
                dependencies.modelsMoved,
              )
            : Effect.void,
        ),
      );
    });

  const inShown = <A>(call: (workspaceId: string | undefined) => Effect.Effect<A>) =>
    Effect.flatMap(shown(), call);

  return {
    commandsWritten: (sentFor: string | undefined, answer: AllowedCommandsWriteAnswerView) =>
      Effect.as(
        Effect.suspend(() => {
          const userId = dependencies.accountId();

          return userId === undefined || userId !== sentFor || "failure" in answer
            ? Effect.void
            : commands.answered(userId, { commands: answer.commands });
        }),
        answer,
      ),
    keysWritten: <Params extends { readonly workspaceId?: string }>(
      params: Params,
      write: (sent: Params) => Effect.Effect<ProviderKeysAnswerView>,
    ) =>
      inShown((workspaceId) => {
        const sent = inWorkspace(params, workspaceId);

        return Effect.flatMap(write(sent), (answer) =>
          Effect.as(keysAnswered(sent.workspaceId, answer), answer),
        );
      }),
    inShown,
    deviceAnswered: <A extends ChatGptDevicePollAnswerView | GeminiPlanPollAnswerView>(
      sentFor: string | undefined,
      answer: A,
    ) => Effect.as("keys" in answer ? keysAnswered(sentFor, answer.keys) : Effect.void, answer),
    tokenWritten: (answer: GitHubTokenAnswerView) =>
      Effect.as(
        Effect.suspend(() => {
          if ("failure" in answer) return Effect.void;
          const userId = dependencies.accountId();

          return Effect.andThen(
            dependencies.repositoriesMoved ?? Effect.void,
            userId === undefined ? Effect.void : token.answered(userId, { token: answer.token }),
          );
        }),
        answer,
      ),
  };
}

const SIGNED_OUT_SINCE = gateClosed(GATE_CLOSED_BY.NO_ACCOUNT);

const COMMANDS_UNANSWERED: AllowedCommandsWriteAnswerView = {
  failure: ALLOWED_COMMANDS_WRITE_FAILURE.UNANSWERED,
};

function allowedCommandWrite(
  { client, accountId }: Pick<AccountAsksDependencies, "client" | "accountId">,
  asked: Asked,
  write: AllowedCommandWriteParams,
  sentFor: string | undefined,
): Effect.Effect<AllowedCommandsWriteAnswerView> {
  const forSender = (call: () => Effect.Effect<AllowedCommandsWriteAnswerView>) =>
    Effect.suspend(() =>
      sentFor !== undefined && accountId() === sentFor
        ? call()
        : Effect.succeed(COMMANDS_UNANSWERED),
    );

  if ("add" in write) return forSender(() => asked(client.addAllowedCommand(write.add)));

  const named = "edit" in write ? write.edit : write.remove;

  return Effect.flatMap(
    forSender(() => asked(client.readAllowedCommands())),
    (answer) => {
      if ("failure" in answer) return Effect.succeed(answer);
      const kept = answer.commands.find((each) => samePrefix(each.prefix, named));

      if ("edit" in write) {
        return kept === undefined
          ? forSender(() => asked(client.addAllowedCommand(write.to)))
          : forSender(() => asked(client.editAllowedCommand(kept.id, write.to)));
      }

      return kept === undefined
        ? Effect.succeed(answer)
        : forSender(() => asked(client.removeAllowedCommand(kept.id)));
    },
  );
}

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
  const drawn = memoryDrawn(save, kernel.createId(), dependencies.member?.(), kernel.now());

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
    composerDrafts,
    composerDraftsHold,
  }: LiveFollows,
  fetched: FetchedReads,
  commandsInTurn: <A>(write: Effect.Effect<A>) => Effect.Effect<A>,
): AccountAsksActs {
  const { client, pool } = dependencies;

  const { keysWritten, inShown, deviceAnswered, tokenWritten, commandsWritten } = writesAnswered(
    dependencies,
    fetched,
  );

  const instantly = atOnce(dependencies);
  const loginsIn = new Map<string, string | undefined>();

  const loginStarted = (
    answer: ChatGptDeviceStartAnswerView | GeminiPlanStartAnswerView,
    workspaceId: string | undefined,
  ) =>
    Effect.sync(() => {
      if ("loginId" in answer) loginsIn.set(answer.loginId, workspaceId);
    });

  const loginAnswered = <A extends ChatGptDevicePollAnswerView | GeminiPlanPollAnswerView>(
    loginId: string,
    answer: A,
  ) =>
    loginsIn.has(loginId) ? deviceAnswered(loginsIn.get(loginId), answer) : Effect.succeed(answer);

  const spendResetCredit = client.useResetCredit.bind(client);

  const keySave = (save: ProviderKeySaveParams) =>
    keysWritten(save, (sent) => asked(client.saveProviderKey(sent)));

  const keyRemove = (removal: ProviderKeyRemoveParams) =>
    keysWritten(removal, (sent) => asked(client.removeProviderKey(sent)));

  const reorder = (order: SubscriptionOrderParams) =>
    keysWritten(order, (sent) => asked(client.reorderSubscriptions(sent)));

  const rename = (label: SubscriptionLabelParams) =>
    keysWritten(label, (sent) => asked(client.renameSubscription(sent)));

  const tokenSave = (save: GitHubTokenSaveParams) =>
    Effect.flatMap(asked(client.saveGitHubToken(save)), tokenWritten);

  const tokenRemove = () => Effect.flatMap(asked(client.removeGitHubToken()), tokenWritten);

  const soundAddNow = instantly(
    soundAdded((sent) => asked(client.addSound(sent)), preferenceRowsOf(dependencies)),
    SIGNED_OUT_SINCE,
  );

  const soundAdd = (add: SoundAddParams) =>
    Effect.suspend(() => soundAddNow({ add, drawnId: dependencies.kernel.createId() }));

  const commandWrite = (write: AllowedCommandWriteParams) =>
    Effect.suspend(() => {
      const sentFor = dependencies.accountId();

      return commandsInTurn(
        Effect.flatMap(allowedCommandWrite(dependencies, asked, write, sentFor), (answer) =>
          commandsWritten(sentFor, answer),
        ),
      );
    });

  return {
    PROVIDER_KEYS_SAVE: instantly(providerKeySaved(keySave, dependencies.kernel), SIGNED_OUT_SINCE),
    PROVIDER_KEYS_REMOVE: instantly(providerKeyRemoved(keyRemove), SIGNED_OUT_SINCE),
    PROVIDER_KEYS_FOR_AGENTS: (change) =>
      keysWritten(change, (sent) => asked(client.setProviderKeyForAgents(sent))),
    PROVIDER_KEYS_USE_RESET_CREDIT: (spend) =>
      keysWritten(spend, (sent) => asked(spendResetCredit(sent))),
    PROVIDER_KEYS_REFRESH_USAGE: (refresh) =>
      keysWritten(refresh, (sent) => asked(client.refreshPlanUsage(sent))),
    SUBSCRIPTION_RENAME: instantly(subscriptionRenamed(rename), SIGNED_OUT_SINCE),
    SUBSCRIPTION_STOP_AT: (stopAt) =>
      keysWritten(stopAt, (sent) => asked(client.setSubscriptionStopAt(sent))),
    SUBSCRIPTIONS_REORDER: instantly(subscriptionsReordered(reorder), SIGNED_OUT_SINCE),
    CHATGPT_DEVICE_START: (start) =>
      inShown((workspaceId) =>
        Effect.tap(
          asked(client.startChatGptDeviceLogin(inWorkspace(start ?? {}, workspaceId))),
          (answer) => loginStarted(answer, workspaceId),
        ),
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
      inShown((workspaceId) =>
        Effect.tap(
          asked(client.startGeminiPlanLogin(inWorkspace(start ?? {}, workspaceId))),
          (answer) => loginStarted(answer, workspaceId),
        ),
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
    ALLOWED_COMMANDS_WRITE: instantly(
      allowedCommandWritten(commandWrite, dependencies.kernel),
      SIGNED_OUT_SINCE,
    ),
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
    SENT_LIST: (read) => asked(client.listSent(read)),
    SLACK_MANAGER_APP_LIST: (read) => asked(client.listSlackManagerApps(read)),
    SLACK_MANAGER_APP_CREATE: (creation) => asked(client.createSlackManagerApp(creation)),
    SLACK_MANAGER_APP_INSTALL_URL: (install) => asked(client.slackManagerAppInstallUrl(install)),
    SLACK_MANAGER_APP_RENAME: (rename) => asked(client.renameSlackManagerApp(rename)),
    SLACK_MEMBER_TOKEN_READ: (read) => asked(client.readSlackMemberToken(read)),
    SLACK_MEMBER_TOKEN_CONNECT: (connect) => asked(client.connectSlackMemberToken(connect)),
    SLACK_MEMBER_TOKEN_DISCONNECT: (removal) => asked(client.disconnectSlackMemberToken(removal)),
    SOUND_READ: (read) => asked(client.readSound(read)),
    SOUND_ADD: soundAdd,
    SOUND_RENAME: declaredWrite(
      pool,
      soundRenamed((rename) => asked(client.renameSound(rename)), preferenceRowsOf(dependencies)),
    ),
    SOUND_REMOVE: (removal) => asked(client.removeSound(removal)),
    VIEW_CHOICE_WRITE: declaredWrite(
      pool,
      viewChoiceWritten((write) => asked(client.writeViewChoice(write))),
    ),
    VIEW_CHOICES_FOLLOW: {
      hold: () => viewChoicesHold.hold,
      retry: () => retriedFor(dependencies.accountId, viewChoices),
    },
    LATER_PUT: declaredWrite(
      pool,
      laterPut(pool, (put, key) => asked(client.putLater(put, key))),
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
      retry: () => retriedFor(dependencies.accountId, later),
    },
    COMPOSER_DRAFT_PUT: (put) => asked(client.putComposerDraft(put)),
    COMPOSER_DRAFT_REMOVE: (removal) => asked(client.removeComposerDraft(removal)),
    COMPOSER_DRAFT_FILE: (read) => asked(client.readComposerDraftFile(read)),
    COMPOSER_DRAFTS_FOLLOW: {
      hold: () => composerDraftsHold.hold,
      retry: () => retriedFor(dependencies.accountId, composerDrafts),
    },
    SOUND_CHOOSE: declaredWrite(
      pool,
      soundChosen((choice) => asked(client.chooseSound(choice)), preferenceRowsOf(dependencies)),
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
    MACHINE_ASK_ANSWER: (answer) => asked(client.answerMachineAsk(answer)),
    MACHINE_ASKS_FOLLOW: {
      hold: () => machineAsksHold.hold,
      retry: () => retriedFor(dependencies.accountId, machineAsks),
    },
    MACHINES_FOLLOW: {
      hold: () => machinesHold.hold,
      retry: () => retriedFor(dependencies.accountId, machines),
    },
    HOSTS_ALLOWED_APPS: () => asked(client.machineAllowedApps()),
    HOSTS_APP_ICON: ({ app }) => asked(client.macAppIcon(app)),
    HOSTS_PAIRING_READ: ({ code }) => asked(client.readHostPairing(code)),
    HOSTS_PAIRING_APPROVE: ({ code }) => asked(client.approveHostPairing(code)),
    HOSTS_PAIRING_DENY: ({ code }) => asked(client.denyHostPairing(code)),
    HOSTS_FOLLOW: {
      hold: () => hostsHold.hold,
      retry: () => retriedFor(dependencies.accountId, hosts),
    },
    HOSTS_PRESENCE_FOLLOW: {
      hold: () => fetched.presenceHold.hold,
      retry: () => fetched.presence.wake(() => true),
    },
    PROVIDER_KEYS_FOLLOW: {
      hold: () => fetched.keysHold.hold,
      retry: () => retriedFor(dependencies.accountId, fetched.keys),
    },
    GITHUB_TOKEN_FOLLOW: {
      hold: () => fetched.tokenHold.hold,
      retry: () => retriedFor(dependencies.accountId, fetched.token),
    },
    ALLOWED_COMMANDS_FOLLOW: {
      hold: () => fetched.commandsHold.hold,
      retry: () => retriedFor(dependencies.accountId, fetched.commands),
    },
    MEMORIES_FOLLOW: {
      hold: ({ workspaceId, managerId }) =>
        memories.hold(new MemoriesKey({ workspaceId, managerId })),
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
      composerDrafts,
      composerDraftsHold,
    } = follows;

    const { presence, presenceHold, keys, keysHold, token, tokenHold, commands, commandsHold } =
      fetched;

    const laterHeldByClient = yield* FiberHandle.make();

    return {
      methods: {
        [GATEWAY_METHOD.ACCOUNT_LATER_HOLD]: () =>
          Effect.as(
            FiberHandle.run(
              laterHeldByClient,
              Effect.scoped(Effect.andThen(laterHold.hold, Effect.never)),
              { onlyIfMissing: true },
            ),
            {},
          ),
        [GATEWAY_METHOD.ACCOUNT_LATER_UNHOLD]: () =>
          Effect.as(FiberHandle.clear(laterHeldByClient), {}),
      },
      acts: actsOf(
        dependencies,
        asked,
        follows,
        fetched,
        (yield* Semaphore.make(1)).withPermits(1),
      ),
      lifetime: Effect.void,
      laid: viewChoicesHold.open,
      open: Effect.gen(function* () {
        yield* memories.open;
        yield* presenceHold.open;
        yield* hostsHold.open;
        yield* machinesHold.open;
        yield* machineAsksHold.open;
        yield* keysHold.open;
        yield* tokenHold.open;
        yield* commandsHold.open;
        yield* laterHold.open;
        yield* composerDraftsHold.open;
      }),
      reset: Effect.gen(function* () {
        yield* memories.end;
        yield* hosts.end;
        yield* machines.end;
        yield* machineAsks.end;
        yield* viewChoices.end;
        yield* later.end;
        yield* composerDrafts.end;
        yield* presence.end;
        yield* keys.end;
        yield* token.end;
        yield* commands.end;
      }),
    };
  });
}
