/**
 * compose-account-asks.ts -- the account's own asks of the service on the window's behalf: its provider keys, a ChatGPT login by device code, its GitHub token, the commands it always allows its agents to run, a workspace's memories, its hosts and a host's pairing, when its devices last beat, its own sounds, and a clip dictated into a box heard as words.
 *
 * Nothing is held here but the reads the host fetches for the windows that
 * hold them (`held-fetch.ts`): the account's provider keys, its GitHub
 * token, its always-allowed commands, and when its devices last beat, asked every `MAC_PRESENCE.POLL_MS`
 * while held, the keys and the token told on their slices (`liveTold`) and
 * the beats as their own event, to the app state every window draws; and the
 * live follows of each workspace's memories Settings › Memory
 * holds and of the account's hosts Settings › Machines holds, followed into the
 * sync engine's pool (`memory-follow.ts`, `hosts-follow.ts`) and told on
 * their slices (`liveTold`), a forget or a removal drawn gone over them the
 * moment it is asked. A write's answer of the keys or the token is laid where
 * they are held; the keys moving ask the models again (`modelsMoved`), and a
 * token saved or removed asks the repositories again first
 * (`repositoriesMoved`). Behind a closed account gate, or on a run that sends
 * nothing, every ask answers unanswered (`account-gate.ts`). A provider key
 * and a GitHub token pass through on their way to the service and are held
 * nowhere here; no answer carries one back.
 */

import type { HostedAgentClient } from "@repo/features";
import {
  ALLOWED_COMMANDS_WRITE_FAILURE,
  type AllowedCommandsWriteAnswerView,
  type AllowedCommandWriteParams,
  type ChatGptDevicePollAnswerView,
  type GeminiPlanPollAnswerView,
  type GitHubTokenAnswerView,
  type ProviderKeysAnswerView,
} from "@repo/features/agent-view";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { samePrefix } from "@repo/features/allowed-command-model";
import { HOSTS_READ } from "@repo/features/host-live";
import type { DevicePresenceAnswer } from "@repo/features/host-wire";
import type { LIVE_READ } from "@repo/features/live-wire";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import { MACHINES_READ } from "@repo/features/machine-live";
import { WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { CHATGPT_DEVICE_LOGIN, type ProviderKeysAnswer } from "@repo/features/provider-key-wire";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import { declaredWrite, type EntityPool } from "@repo/sync";
import { Clock, Duration, Effect, Option, Schedule, type Scope, Semaphore } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { type AccountGateDependencies, type Asked, askedOf, gateOf } from "./account-gate.js";
import { soundChosen, soundRenamed } from "./account-preferences-follow.js";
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
import {
  type AccountHeld,
  accountHeld,
  type HeldFetch,
  heldFetch,
  unfetched,
} from "./held-fetch.js";
import type { HeldKeptStore } from "./held-kept.js";
import { type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import { heldHosts, hostRemove } from "./hosts-follow.js";
import type { HeldSlice } from "./live-collection.js";
import { heldMachineAsks } from "./machine-asks-follow.js";
import { heldMachines, machineChange, machineRemove } from "./machines-follow.js";
import { heldMemories, MemoriesKey, memoryForget, memorySave } from "./memory-follow.js";
import { heldViewChoices, viewChoiceWritten } from "./view-choices-follow.js";
import type { WindowFocus } from "./window-focus.js";

/** The service's side of the account's asks, as this concern asks it. */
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
  | "forgetMemory"
  | "saveMemory"
  | "readSound"
  | "addSound"
  | "renameSound"
  | "removeSound"
  | "chooseSound"
  | "writeViewChoice"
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
  readonly kernel: Pick<HostKernel, "emit"> & AccountGateDependencies["kernel"];
  readonly client: AccountAsksClient;
  /** The account signed in now, by its id, which every live read names; none where nobody is. */
  readonly accountId: () => string | undefined;
  /** The windows coming forward, on which every fetched read a window holds is asked again. */
  readonly focus: WindowFocus;
  /** The sync engine's pool, which the memories and the hosts stand in and a forget or a removal is drawn over. */
  readonly pool: EntityPool;
  /** The models asked again, as the keys moving move which models no credential pays for (`AgentsComposer.modelsMoved`). */
  readonly modelsMoved: Effect.Effect<void>;
  /** Every workspace's repositories the windows hold asked again, as a token saved or removed moves them, answering once each has landed (`TasksComposer.repositoriesMoved`); none asks nothing. */
  readonly repositoriesMoved?: Effect.Effect<void>;
  /** Where the held reads that keep their last answer across a launch keep it, the view choices, the memories and the hosts among them; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
}

/** The agents' acts this composer answers: a host removed, a host's pairing read, approved, or denied, and the apps the account's machines always allow read. */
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

/** The agents' live follows this composer answers: the account's hosts, and their devices' beats. */
export type AccountAsksAgentFollow =
  | "HOSTS_FOLLOW"
  | "HOSTS_PRESENCE_FOLLOW"
  | "MACHINES_FOLLOW"
  | "MACHINE_ASKS_FOLLOW";

/** The acts this composer answers: the account's own asks, the hosts' and their pairing's, and the live follows of a workspace's memories, the account's hosts, and their devices' beats. */
type AccountAsksActs = HostActTable<typeof ACCOUNT_ASK_ACTS> &
  HostActTable<typeof ACCOUNT_ASK_FOLLOWS> &
  HostActTable<Pick<typeof AGENT_ACTS, AccountAsksAgentAct>> &
  HostActTable<Pick<typeof AGENT_FOLLOWS, AccountAsksAgentFollow>>;

export interface AccountAsksComposer extends Composer {
  /** The account's own asks and the hosts', answered directly as the panel's port asks them. */
  readonly acts: AccountAsksActs;
  /** The view choices' hold taken anew under the account signed in, their kept answer laid, as the gate opening asks before the task list stands, since its tree is grouped by one. */
  readonly laid: Effect.Effect<void>;
  /** Every other hold taken anew under the account signed in, as the gate opening asks. */
  readonly open: Effect.Effect<void>;
  /** Every read held let go, as a sign-out lets them go. */
  readonly reset: Effect.Effect<void>;
}

/** The live follows' reads the windows hold (`contract/live-follow.ts`), each held through its stream's scope. */
interface LiveFollows {
  /** Every workspace's memories Settings › Memory holds, by the workspace. */
  readonly memories: HeldSlice<MemoriesKey>;
  /** The account's hosts Settings › Machines holds, by the account. */
  readonly hosts: HeldSlice<string>;
  /** The windows' one hold on the hosts, under the account signed in. */
  readonly hostsHold: AccountHeld;
  /** The account's machines Settings › Machines holds, by the account. */
  readonly machines: HeldSlice<string>;
  /** The windows' one hold on the machines, under the account signed in. */
  readonly machinesHold: AccountHeld;
  /** The asks the account's machines hold for its answer, by the account. */
  readonly machineAsks: HeldSlice<string>;
  /** The windows' one hold on the asks, under the account signed in. */
  readonly machineAsksHold: AccountHeld;
  /** The account's view choices the windows hold, by the account. */
  readonly viewChoices: HeldSlice<string>;
  /** The windows' one hold on the view choices, under the account signed in. */
  readonly viewChoicesHold: AccountHeld;
}

/** The reads the host fetches for the windows that hold them, and the windows' holds on them. */
interface FetchedReads {
  /** When the account's own devices last beat, by the account. */
  readonly presence: HeldFetch<string, AppDevicePresence>;
  /** The windows' hold on the beats, under the account signed in. */
  readonly presenceHold: AccountHeld;
  /** The account's own provider keys, by the account. */
  readonly keys: HeldFetch<string, AppProviderKeyList>;
  /** The windows' hold on the keys, under the account signed in. */
  readonly keysHold: AccountHeld;
  /** The account's own GitHub token, by the account. */
  readonly token: HeldFetch<string, AppGitHubToken>;
  /** The windows' hold on the token, under the account signed in. */
  readonly tokenHold: AccountHeld;
  /** The account's always-allowed commands, by the account. */
  readonly commands: HeldFetch<string, AppAllowedCommandList>;
  /** The windows' hold on the commands, under the account signed in. */
  readonly commandsHold: AccountHeld;
}

/** Whether a device-code login's poll ends its wait: settled one way or another, or unanswered, which the window offers to start over from. */
function deviceSettled(answer: ChatGptDevicePollAnswerView): boolean {
  return "failure" in answer || answer.outcome !== CHATGPT_DEVICE_LOGIN.PENDING;
}

/** Whether a Google AI plan login's poll ends its wait: moved past the outcome the window draws, or unanswered, which the window offers to start over from. */
function geminiPlanMoved(
  since: GeminiPlanPollAnswerView,
  answer: GeminiPlanPollAnswerView,
): boolean {
  return "failure" in answer || "failure" in since || answer.outcome !== since.outcome;
}

/** The keys and plans an answer of the service's says the account holds, without what it says of the one write. */
function keyListOf(answer: ProviderKeysAnswer): AppProviderKeyList {
  return answer.subscriptions === undefined
    ? { keys: answer.keys }
    : { keys: answer.keys, subscriptions: answer.subscriptions };
}

/** The beats as the service answered them, each aged at `askedAt`, the host's instant as the answer landed. */
function presenceOf(answer: DevicePresenceAnswer, askedAt: number): AppDevicePresence {
  return {
    beats: answer.devices.map(({ deviceId, ageMs }) => ({ deviceId, beatAt: askedAt - ageMs })),
    askedAt,
  };
}

/** The live follows of the workspaces' memories and the account's hosts, behind the gate, each told on its slice. */
function liveFollows(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<LiveFollows, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, accountId, pool } = dependencies;
    const gate = gateOf(dependencies);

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

    return {
      memories,
      hosts,
      hostsHold: yield* accountHeld(hosts, accountId),
      machines,
      machinesHold: yield* accountHeld(machines, accountId),
      machineAsks,
      machineAsksHold: yield* accountHeld(machineAsks, accountId),
      viewChoices,
      viewChoicesHold: yield* accountHeld(viewChoices, accountId),
    };
  });
}

/**
 * The beats behind the gate, told whole on their slice, asked for the
 * account signed in now alone, since the service answers that account's.
 * Note that an ask which fails, its deadline of
 * `MAC_PRESENCE.READ_TIMEOUT_MS` among the ways, after one answered keeps
 * the beats it answered, marked stale, under the new instant, so a window
 * says it cannot check rather than that a device left.
 */
function fetchedPresence(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<HeldFetch<string, AppDevicePresence>, never, Scope.Scope> {
  const { client, kernel, focus, accountId } = dependencies;

  return heldFetch<typeof LIVE_READ.DEVICE_PRESENCE, string>({
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: gateOf(dependencies),
    focus,
    every: Duration.millis(MAC_PRESENCE.POLL_MS),
    fetch: (userId, held) =>
      Effect.gen(function* () {
        if (userId !== accountId()) return Option.none();
        // Note that a read past its deadline fails like any other, so a window says it cannot check rather than letting every device age away while it hangs.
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

/**
 * The fetched reads behind the gate, each told whole on its slice. Note
 * that the beats, the keys, and the GitHub token are asked for the account
 * signed in now alone, since the service answers that account's, and that
 * the models are asked again as the keys move, since a key, a plan, or a
 * plan's default moves which models no credential pays for.
 */
function fetchedReads(
  dependencies: AccountAsksDependencies,
  asked: Asked,
): Effect.Effect<FetchedReads, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { client, kernel, focus, accountId } = dependencies;
    const gate = gateOf(dependencies);
    const presence = yield* fetchedPresence(dependencies, asked);

    const keys = yield* heldFetch<typeof LIVE_READ.PROVIDER_KEYS, string>({
      empty: NO_KEYS_HELD,
      path: (userId) => [userId],
      gate,
      focus,
      fetch: (userId, held) =>
        userId === accountId()
          ? Effect.flatMap(asked(client.readProviderKeys()), (answer) => {
              if ("failure" in answer) return unfetched(answer.cause);
              const list = keyListOf(answer);
              // Note that the first answer asks nothing of the models, which are asked as a window holds them.
              const moved = held !== undefined && JSON.stringify(held) !== JSON.stringify(list);

              return Effect.as(moved ? dependencies.modelsMoved : Effect.void, Option.some(list));
            })
          : Effect.succeed(Option.none()),
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.PROVIDER_KEYS_FOLLOW),
    });

    const token = yield* heldFetch<typeof LIVE_READ.GITHUB_TOKEN, string>({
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
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.GITHUB_TOKEN_FOLLOW),
    });

    const commands = yield* heldFetch<typeof LIVE_READ.ALLOWED_COMMANDS, string>({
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
      tell: liveTold(kernel.emit, ACCOUNT_ASK_FOLLOWS.ALLOWED_COMMANDS_FOLLOW),
    });

    return {
      presence,
      presenceHold: yield* accountHeld(presence, accountId),
      commands,
      commandsHold: yield* accountHeld(commands, accountId),
      keys,
      keysHold: yield* accountHeld(keys, accountId),
      token,
      tokenHold: yield* accountHeld(token, accountId),
    };
  });
}

/** What a write of the keys, a device-code login, or the token answers, each laid where its read is held before it answers the window that asked. */
function writesAnswered(
  dependencies: AccountAsksDependencies,
  { keys, token, commands }: Pick<FetchedReads, "keys" | "token" | "commands">,
) {
  /** The keys as an answer of the service's leaves them, laid for the account signed in where it carries them, and the models asked again, whose marks they move. */
  const keysAnswered = (answer: ProviderKeysAnswerView) =>
    Effect.suspend(() => {
      const userId = dependencies.accountId();

      return userId === undefined || !("keys" in answer)
        ? Effect.void
        : Effect.andThen(keys.answered(userId, keyListOf(answer)), dependencies.modelsMoved);
    });

  return {
    /**
     * A write's answer of the account's always-allowed commands, laid as the
     * list stands where it carries it, and answered whole to the window that
     * asked. Note that it is laid only while the account that sent the write
     * (`sentFor`) is still the one signed in, because an answer landing after
     * a switch is the other account's list.
     */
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
    /** A write's answer of the account's keys, laid as the keys stand where it carries them, and answered whole to the window that asked. */
    keysWritten: (answer: ProviderKeysAnswerView) => Effect.as(keysAnswered(answer), answer),
    /** A plan login's wait, code, or cancel answered whole to the window that asked; once it connected, the keys it carries laid as a write's are. */
    deviceAnswered: <A extends ChatGptDevicePollAnswerView | GeminiPlanPollAnswerView>(answer: A) =>
      Effect.as("keys" in answer ? keysAnswered(answer.keys) : Effect.void, answer),
    /**
     * A token's write answered whole to the window that asked; where the
     * service took it, the repositories every list holds asked again, since
     * what the token reaches moved, and then its answer laid on the held token
     * for the account signed in. Note that the lists land before the token,
     * because a surface the token draws, setup's Add repository, would
     * otherwise offer the list read before it, with none of its repositories;
     * the write's press stays busy meanwhile.
     */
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

/** A write the account that sent it can no longer make, answered as no answer at all. */
const COMMANDS_UNANSWERED: AllowedCommandsWriteAnswerView = {
  failure: ALLOWED_COMMANDS_WRITE_FAILURE.UNANSWERED,
};

/**
 * One write of the always-allowed commands sent to the service for the
 * account that asked it (`sentFor`): an add as it stands, and an edit or a
 * removal by its first words, read off the list as the service answers it
 * now, since an id the window saw may have been replaced by a take-back
 * that added the command again. A removal of words the list no longer
 * holds answers the list as it stands, and an edit of them adds the words
 * it puts in their place, since those are what the member asked to keep. Note that each call is sent only while that
 * account is still the one signed in, because a write waits its turn
 * behind others and must not land on whoever signed in meanwhile.
 */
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

/** `read` asked again for the account signed in now, as Try again asks; nothing while nobody is. */
function retriedFor(
  accountId: () => string | undefined,
  read: Pick<HeldFetch<string, unknown>, "retry">,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const userId = accountId();

    return userId === undefined ? Effect.void : read.retry(userId);
  });
}

/** The account's own asks (`ACCOUNT_ASK_ACTS`), the hosts' (`AGENT_ACTS`), and the live follows of the memories and the hosts, answered as the panel's port asks them. */
function actsOf(
  dependencies: AccountAsksDependencies,
  asked: Asked,
  {
    memories,
    hosts,
    hostsHold,
    machines,
    machinesHold,
    machineAsks,
    machineAsksHold,
    viewChoices,
    viewChoicesHold,
  }: LiveFollows,
  fetched: FetchedReads,
  commandsInTurn: <A>(write: Effect.Effect<A>) => Effect.Effect<A>,
): AccountAsksActs {
  const { client, pool } = dependencies;

  const { keysWritten, deviceAnswered, tokenWritten, commandsWritten } = writesAnswered(
    dependencies,
    fetched,
  );

  return {
    PROVIDER_KEYS_SAVE: (save) => Effect.flatMap(asked(client.saveProviderKey(save)), keysWritten),
    PROVIDER_KEYS_REMOVE: (removal) =>
      Effect.flatMap(asked(client.removeProviderKey(removal)), keysWritten),
    PROVIDER_KEYS_FOR_AGENTS: (change) =>
      Effect.flatMap(asked(client.setProviderKeyForAgents(change)), keysWritten),
    PROVIDER_KEYS_USE_RESET_CREDIT: (spend) =>
      Effect.flatMap(asked(client.useResetCredit(spend)), keysWritten),
    PROVIDER_KEYS_REFRESH_USAGE: (refresh) =>
      Effect.flatMap(asked(client.refreshPlanUsage(refresh)), keysWritten),
    SUBSCRIPTION_RENAME: (rename) =>
      Effect.flatMap(asked(client.renameSubscription(rename)), keysWritten),
    SUBSCRIPTIONS_REORDER: (order) =>
      Effect.flatMap(asked(client.reorderSubscriptions(order)), keysWritten),
    CHATGPT_DEVICE_START: (start) => asked(client.startChatGptDeviceLogin(start)),
    // Note that the login is asked after here, on the interval its start named, so a window waits on one answer rather than asking again on a timer of its own.
    CHATGPT_DEVICE_WAIT: ({ loginId, intervalSeconds }) => {
      const interval = Duration.seconds(intervalSeconds);
      const poll = Effect.suspend(() => asked(client.pollChatGptDeviceLogin({ loginId })));

      return Effect.andThen(
        Effect.sleep(interval),
        Effect.repeat(poll, { schedule: Schedule.spaced(interval), until: deviceSettled }),
      ).pipe(Effect.flatMap(deviceAnswered));
    },
    CHATGPT_DEVICE_CANCEL: (login) =>
      Effect.flatMap(asked(client.cancelChatGptDeviceLogin(login)), deviceAnswered),
    GEMINI_PLAN_START: (start) => asked(client.startGeminiPlanLogin(start)),
    // Note that the login is asked after here until it moves past what the window draws, as Codex's is, so the address arrives and the sign-in lands on one answer each.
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
      ).pipe(Effect.flatMap(deviceAnswered));
    },
    GEMINI_PLAN_CODE: (code) =>
      Effect.flatMap(asked(client.sendGeminiPlanLoginCode(code)), deviceAnswered),
    GEMINI_PLAN_CANCEL: (login) =>
      Effect.flatMap(asked(client.cancelGeminiPlanLogin(login)), deviceAnswered),
    GITHUB_TOKEN_SAVE: (save) => Effect.flatMap(asked(client.saveGitHubToken(save)), tokenWritten),
    GITHUB_TOKEN_REMOVE: () => Effect.flatMap(asked(client.removeGitHubToken()), tokenWritten),
    // Note that the commands' writes run one at a time, each laying its answer before the next is sent, because a write's answer is the whole list and one landing late would lay an older list over a newer.
    ALLOWED_COMMANDS_WRITE: (write) =>
      Effect.suspend(() => {
        const sentFor = dependencies.accountId();

        return commandsInTurn(
          Effect.flatMap(allowedCommandWrite(dependencies, asked, write, sentFor), (answer) =>
            commandsWritten(sentFor, answer),
          ),
        );
      }),
    MEMORIES_FORGET: declaredWrite(
      pool,
      memoryForget((forget) => asked(client.forgetMemory(forget))),
    ),
    // A correction's words are drawn over its memory the moment it is asked; a new memory draws as the read carries it.
    MEMORIES_SAVE: declaredWrite(
      pool,
      memorySave((save) => asked(client.saveMemory(save))),
    ),
    // Note that a sound's bytes and name pass through once, to the window that asked or on to the service, and are noted nowhere, as the service keeps them alone.
    SOUND_READ: (read) => asked(client.readSound(read)),
    SOUND_ADD: (add) => asked(client.addSound(add)),
    // A rename and a choice are drawn over the account's row the moment they are asked.
    SOUND_RENAME: declaredWrite(
      pool,
      soundRenamed((rename) => asked(client.renameSound(rename)), dependencies.accountId),
    ),
    SOUND_REMOVE: (removal) => asked(client.removeSound(removal)),
    // A view choice kept or forgotten is drawn over the held choices the moment it is asked.
    VIEW_CHOICE_WRITE: declaredWrite(
      pool,
      viewChoiceWritten((write) => asked(client.writeViewChoice(write))),
    ),
    // The view choices are held for the windows while one draws a surface that reads one, under the account signed in.
    VIEW_CHOICES_FOLLOW: {
      hold: () => viewChoicesHold.hold,
      retry: () => retriedFor(dependencies.accountId, viewChoices),
    },
    SOUND_CHOOSE: declaredWrite(
      pool,
      soundChosen((choice) => asked(client.chooseSound(choice)), dependencies.accountId),
    ),
    // Note that the clip passes through once and is noted nowhere, because its words are the developer's voice.
    DICTATION_TRANSCRIBE: (clip) => asked(client.transcribeDictation(clip)),
    // Note that the offer and the answer pass through once and are noted nowhere, as the call's audio never touches the host.
    VOICE_OPEN: (offer) => asked(client.openVoiceSession(offer)),
    // Note that the beat carries nothing and its answer is read by no one, so a signed-out window's is dropped at the gate.
    ACCOUNT_ACTIVE: () => Effect.asVoid(asked(client.markActive())),
    // Note that a phone's token passes through once and is noted nowhere, as the service keeps it alone.
    PUSH_DEVICE_REGISTER: (device) => asked(client.registerPushDevice(device)),
    PUSH_DEVICE_UNREGISTER: (device) => asked(client.unregisterPushDevice(device)),
    PUSH_DEVICE_STATUS: (device) => asked(client.pushDeviceStatus(device)),
    PUSH_DEVICE_NOTIFY: (choice) => asked(client.setPushDeviceNotify(choice)),
    LIVE_ACTIVITY_START_TOKEN: (token) => asked(client.registerLiveActivityStartToken(token)),
    LIVE_ACTIVITY_TOKEN: (token) => asked(client.registerLiveActivityToken(token)),
    LIVE_ACTIVITY_ENDED: (phone) => asked(client.endLiveActivity(phone)),
    // A removal is drawn gone over the held hosts the moment it is asked.
    HOSTS_REMOVE: declaredWrite(
      pool,
      hostRemove((id) => asked(client.removeHost(id))),
      { read: ({ id }) => Effect.succeed(id) },
    ),
    // A change is drawn over its machine, and a removal draws it gone, over the held machines the moment it is asked.
    MACHINES_CHANGE: declaredWrite(
      pool,
      machineChange((change) => asked(client.changeMachine(change))),
    ),
    MACHINES_REMOVE: declaredWrite(
      pool,
      machineRemove((id) => asked(client.removeMachine(id))),
      { read: ({ id }) => Effect.succeed(id) },
    ),
    // Note that an ask's answer is the service's to settle, first answer standing, and the held asks show it as the read carries it.
    MACHINE_ASK_ANSWER: (answer) => asked(client.answerMachineAsk(answer)),
    // The asks are held for the windows while one could draw them, under the account signed in.
    MACHINE_ASKS_FOLLOW: {
      hold: () => machineAsksHold.hold,
      retry: () => retriedFor(dependencies.accountId, machineAsks),
    },
    // The machines are held for the windows while Settings › Machines draws them, under the account signed in.
    MACHINES_FOLLOW: {
      hold: () => machinesHold.hold,
      retry: () => retriedFor(dependencies.accountId, machines),
    },
    // Note that the apps are asked afresh each time a window lists them, and kept nowhere here.
    HOSTS_ALLOWED_APPS: () => asked(client.machineAllowedApps()),
    HOSTS_APP_ICON: ({ app }) => asked(client.macAppIcon(app)),
    HOSTS_PAIRING_READ: ({ code }) => asked(client.readHostPairing(code)),
    HOSTS_PAIRING_APPROVE: ({ code }) => asked(client.approveHostPairing(code)),
    HOSTS_PAIRING_DENY: ({ code }) => asked(client.denyHostPairing(code)),
    // The hosts are held for the windows while Settings › Machines draws them, under the account signed in; a removal is drawn gone over them the moment it is asked.
    HOSTS_FOLLOW: {
      hold: () => hostsHold.hold,
      retry: () => retriedFor(dependencies.accountId, hosts),
    },
    // The beats are held for the windows while any draws a device's standing, under the account signed in. Note that they are asked again only where a window holds them, as a window coming forward asks them.
    HOSTS_PRESENCE_FOLLOW: {
      hold: () => fetched.presenceHold.hold,
      retry: () => fetched.presence.wake(() => true),
    },
    // The keys are held for the windows while any draws them, under the account signed in; each write's own answer is laid there too.
    PROVIDER_KEYS_FOLLOW: {
      hold: () => fetched.keysHold.hold,
      retry: () => retriedFor(dependencies.accountId, fetched.keys),
    },
    // The token is held for the windows while any draws it, under the account signed in; a save's and a removal's own answer is laid there too.
    GITHUB_TOKEN_FOLLOW: {
      hold: () => fetched.tokenHold.hold,
      retry: () => retriedFor(dependencies.accountId, fetched.token),
    },
    // The always-allowed commands are held for the windows while Settings › Agents draws them, under the account signed in; each write's own answer is laid there too.
    ALLOWED_COMMANDS_FOLLOW: {
      hold: () => fetched.commandsHold.hold,
      retry: () => retriedFor(dependencies.accountId, fetched.commands),
    },
    // A workspace's memories are held for the windows while Settings › Memory shows them; a forget is drawn gone over them the moment it is asked.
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
    } = follows;

    const { presence, presenceHold, keys, keysHold, token, tokenHold, commands, commandsHold } =
      fetched;

    return {
      methods: {},
      acts: actsOf(
        dependencies,
        asked,
        follows,
        fetched,
        (yield* Semaphore.make(1)).withPermits(1),
      ),
      lifetime: Effect.void,
      laid: viewChoicesHold.open,
      // Note that the beats, the hosts, the machines, the keys, and the token are held anew under whoever signed in, in place of the hold before, rather than followed again under the account they were held for.
      open: Effect.gen(function* () {
        yield* memories.open;
        yield* presenceHold.open;
        yield* hostsHold.open;
        yield* machinesHold.open;
        yield* machineAsksHold.open;
        yield* keysHold.open;
        yield* tokenHold.open;
        yield* commandsHold.open;
      }),
      // Note that the windows' holds stand through a sign-out, so a session signing in follows them anew (`open`).
      reset: Effect.gen(function* () {
        yield* memories.end;
        yield* hosts.end;
        yield* machines.end;
        yield* machineAsks.end;
        yield* viewChoices.end;
        yield* presence.end;
        yield* keys.end;
        yield* token.end;
        yield* commands.end;
      }),
    };
  });
}
