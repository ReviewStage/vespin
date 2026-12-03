import { type HostedMachineCommandClient, MACHINE_COMMAND_CALL_FAILURE } from "@repo/features";
import { base64Bytes } from "@repo/features/agent-wire";
import type { DeviceArch, DeviceMachine, DevicePlatform } from "@repo/features/device-agent-wire";
import { MACHINE_ASKS_READ, machineAsksOfLiveRows } from "@repo/features/machine-ask-live";
import {
  MACHINE_ASK_BOUNDS,
  type MachineAskStandingAnswer,
  type MachineAskSubject,
} from "@repo/features/machine-ask-wire";
import {
  MACHINE_COMMANDS_READ,
  type MachineCommandsLiveAnswer,
  machineCommandsOfLiveRows,
} from "@repo/features/machine-command-live";
import {
  type AllowedAppLook,
  COMPUTER_ACTION,
  COMPUTER_BOUNDS,
  COMPUTER_PERMISSION,
  type ComputerAction,
  type ComputerApp,
  type ComputerPermission,
  computerPermissionsNamed,
  isMacAppIconCommand,
  isMacComputerCommand,
  isMacShellCommand,
  MACHINE_COMMAND_BOUNDS,
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
  MACHINE_REFUSAL,
  type MacAppIconCommand,
  type MacComputerCommand,
  type MachineCommandKind,
  type MachineCommandMode,
  type MachineCommandRead,
  type MachineCommandRefusal,
  type MachineCommandResult,
  type MachineDeviceSettings,
  type MacShellResult,
  machineAskSeconds,
  machineCommandKindsQuery,
  machineCommandResultSchema,
} from "@repo/features/machine-command-wire";
import { MACHINES_READ, machinesOfLiveRows } from "@repo/features/machine-live";
import { MACHINE_REFUSAL_NEXT } from "@repo/features/machine-refusal-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { RECORDING_FAILURE } from "@repo/features/recording-wire";
import { carried, GATEWAY_EVENT } from "@repo/gateway";
import {
  Clock,
  Config,
  Deferred,
  Duration,
  Effect,
  FiberMap,
  FiberSet,
  Option,
  Queue,
  Schedule,
  Schema,
  type Scope,
  Stream,
  SubscriptionRef,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type { ChildProcessSpawner } from "effect/process";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import {
  COMPUTER_HELPER_FAILURE,
  COMPUTER_HELPER_OP,
  type ComputerAppPin,
  type ComputerCursorOwner,
  type ComputerHelperAnswer,
  type ComputerHelperRecording,
  type ComputerHelperRequest,
  type ComputerPermissions,
  type ComputerUseHelperSeam,
} from "./computer-use-helper.js";
import { computerUseRead } from "./computer-use-read.js";
import {
  type MACHINE_COMMAND_ACTS,
  MACHINE_COMMAND_FOLLOWS,
  type MacApp,
} from "./contract/index.js";
import { Environment, Reporter } from "./effect/seams.js";
import type { HeldKeptStore } from "./held-kept.js";
import { ActRefused, type HostActTable, liveTold } from "./host-acts.js";
import type { HOST_PLATFORM_CONCERN, PlatformConcernMethods } from "./host-concerns.js";
import type { HostKernel } from "./host-kernel.js";
import { decodedLiveRows, LIVE_RESTART, waitOrRegained } from "./live-follow.js";
import {
  isMachineShellAsk,
  MACHINE_COMMAND_DECISION,
  type MachineCommandAnswer,
  type MachineCommandAsk,
} from "./machine-command-ask.js";
import { type MacShell, runMachineCommand } from "./machine-command-runner.js";
import type { RunMode } from "./run-mode.js";
import type { ThisMachineDevice } from "./this-machine-device.js";
import type { WindowFocus } from "./window-focus.js";

const DIED_REST = Duration.seconds(5);

const LISTENING_EVERY = Duration.seconds(15);

const CLAIM_RETRY = { every: Duration.seconds(1), times: 5 } as const;

const DEFAULT_SHELL = "/bin/zsh";

const VARIABLE = { HOME: "HOME", SHELL: "SHELL" } as const;

const DEVICE_LOOK_EVERY = Duration.seconds(15);

const DEVICE_LOOK = { AGAIN: "again", HEARD: "heard" } as const;

interface Joined {
  readonly userId: string;
  readonly deviceId: string;
  readonly settings: MachineDeviceSettings;
  readonly pending?: MachineDeviceSettings | undefined;
  readonly looks?: readonly string[] | undefined;
}

type DeviceLook =
  | { readonly kind: typeof DEVICE_LOOK.AGAIN }
  | {
      readonly kind: typeof DEVICE_LOOK.HEARD;
      readonly from: Joined;
      readonly service: MachineDeviceSettings;
    };

const LOOK_AGAIN: DeviceLook = { kind: DEVICE_LOOK.AGAIN };

const DESCRIBE_WITHIN = Duration.seconds(10);

const RELEASE_WITHIN = Duration.seconds(10);

const CURSOR_TAKEN_WORDS = "the agent took its cursor up again.";

const STILL_CURSOR: ReadonlySet<string> = new Set([
  COMPUTER_ACTION.LIST_APPS,
  COMPUTER_ACTION.RECORD,
  COMPUTER_ACTION.STOP_RECORDING,
]);

export type MachineCommandClient = Pick<
  HostedMachineCommandClient,
  | "liveRead"
  | "claim"
  | "listening"
  | "settle"
  | "postRecording"
  | "join"
  | "saveDeviceSettings"
  | "saveDeviceAppLooks"
  | "postAsk"
  | "lapseAsk"
  | "closeAsk"
  | "answerAsk"
>;

export interface MachineCommandsDevice extends ThisMachineDevice {
  readonly machine: Effect.Effect<
    {
      readonly name: string;
      readonly platform: DevicePlatform;
      readonly arch: DeviceArch;
    } & DeviceMachine
  >;
  readonly settings: Effect.Effect<MachineDeviceSettings>;
  readonly applySettings: (settings: MachineDeviceSettings) => Effect.Effect<boolean>;
}

export interface MachineCommandsDependencies {
  kernel: Pick<HostKernel, "emit" | "now"> & { runMode: Pick<RunMode, "sendsNetwork"> };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  mode: Effect.Effect<MachineCommandMode>;
  changed: Effect.Effect<Stream.Stream<unknown>, never, Scope.Scope>;
  allowAlways: Effect.Effect<boolean>;
  client: MachineCommandClient;
  computer?: MacComputerUse;
  turnEnded?: (agentId: string) => Effect.Effect<void>;
  agentName?: (agentId: string) => string | undefined;
  device?: MachineCommandsDevice;
  /** The windows coming forward, on which computer use is read again where Settings holds it. */
  focus: WindowFocus;
  /** Where the account keeps computer use last read across a launch; none keeps nothing past the session. */
  held?: HeldKeptStore | undefined;
}

const joinedAs = (joined: Joined | undefined, userId: string) =>
  joined?.userId === userId ? joined.deviceId : undefined;

const sameApps = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((app, index) => app === other[index]);

const sameSettings = (one: MachineDeviceSettings, other: MachineDeviceSettings) =>
  one.commandMode === other.commandMode &&
  one.computerUse === other.computerUse &&
  sameApps(one.alwaysAllowedApps, other.alwaysAllowedApps);

function heardSettings(
  rows: typeof MACHINES_READ.rows.Type,
  deviceId: string,
): MachineDeviceSettings | undefined {
  return machinesOfLiveRows(rows.machines).find((machine) => machine.id === deviceId)?.settings;
}

interface NamedApp {
  readonly bundleId: string;
  readonly name: string;
  readonly iconPng?: string;
}

interface AppNaming {
  readonly app: NamedApp;
  readonly stands: boolean;
}

function postedLooks(named: readonly NamedApp[]): readonly AllowedAppLook[] {
  let room = COMPUTER_BOUNDS.MAX_LOOKS_ICON_CHARS;

  return named.map(({ bundleId, name, iconPng }) => {
    const fits =
      iconPng !== undefined &&
      iconPng.length <= COMPUTER_BOUNDS.MAX_ICON_CHARS &&
      iconPng.length <= room;

    if (!fits) return { app: bundleId, name };
    room -= iconPng.length;

    return { app: bundleId, name, iconPng };
  });
}

export interface MacComputerUse {
  readonly helper: ComputerUseHelperSeam;
  readonly enabled: Effect.Effect<boolean>;
  readonly offered: Effect.Effect<boolean>;
  readonly allowedApps: Effect.Effect<readonly string[]>;
  readonly allowApp: (app: string) => Effect.Effect<boolean>;
}

export interface MachineCommandsComposer extends Composer {
  readonly acts: HostActTable<typeof MACHINE_COMMAND_ACTS> &
    HostActTable<typeof MACHINE_COMMAND_FOLLOWS>;
}

interface GateStanding {
  readonly userId: string;
  readonly shell: boolean;
  readonly apps: boolean;
}

function sameGate(now: GateStanding | undefined, was: GateStanding): boolean {
  return now?.userId === was.userId && now.shell === was.shell && now.apps === was.apps;
}

function kindsOf(standing: GateStanding): readonly MachineCommandKind[] {
  return standing.apps
    ? [MACHINE_COMMAND_KIND.SHELL, MACHINE_COMMAND_KIND.COMPUTER, MACHINE_COMMAND_KIND.APP_ICON]
    : [MACHINE_COMMAND_KIND.SHELL];
}

const COMMANDS_NEVER: MachineCommandRefusal = {
  refused:
    "Not run: the developer doesn't let agents run commands on their Mac (Settings › This Mac is set to Never). " +
    MACHINE_REFUSAL_NEXT.SETTING,
};

const SWITCHED_OFF: MacShellResult = {
  exitCode: null,
  stdout: "",
  stderr: `Not run: commands on this Mac were switched off as it arrived. ${MACHINE_REFUSAL_NEXT.LATER}`,
  truncated: false,
  timedOut: false,
};

const DECLINED: MachineCommandRefusal = {
  refused: `Not run: the developer declined this command. ${MACHINE_REFUSAL_NEXT.DECLINED}`,
  outcome: MACHINE_REFUSAL.DECLINED,
};

function declinedWith(
  declined: MachineCommandRefusal,
  note: string | undefined,
): MachineCommandRefusal {
  return note === undefined
    ? declined
    : { ...declined, refused: `${declined.refused} They said: "${note}"` };
}

type Answered = Pick<MachineCommandAnswer, "decision" | "note">;

interface HeldAsk {
  readonly ask: MachineCommandAsk;
  readonly userId: string;
  readonly decided: Deferred.Deferred<Answered>;
  posted?: Deferred.Deferred<boolean>;
}

function subjectOf(ask: MachineCommandAsk): MachineAskSubject {
  return isMachineShellAsk(ask) ? { command: ask.command } : { app: ask.app };
}

function answeredOf(standing: MachineAskStandingAnswer): Answered {
  return standing.note === undefined
    ? { decision: standing.decision }
    : { decision: standing.decision, note: standing.note };
}

function isFailed<A extends object>(
  answer: A,
): answer is Extract<A, { readonly failure: unknown }> {
  return "failure" in answer;
}

const ASK_CALL_RETRY = { schedule: Schedule.spaced(Duration.seconds(1)), times: 3 } as const;

const POST_WITHIN = Duration.seconds(5);

const WITHDRAWN_SETTLE = Duration.seconds(5);

const UNANSWERED: MachineCommandRefusal = {
  refused:
    "Not run: the developer did not answer in time whether to allow this command on their Mac. " +
    MACHINE_REFUSAL_NEXT.UNANSWERED,
  outcome: MACHINE_REFUSAL.UNANSWERED,
};

const ACCOUNT_CHANGED: MachineCommandRefusal = {
  refused:
    "Not run: the account signed in on the developer's Mac changed before it was allowed. " +
    MACHINE_REFUSAL_NEXT.LATER,
};

const NO_PERMISSIONS: ComputerPermissions = { screenRecording: false, accessibility: false };

const APPS_OFF_WORDS =
  "the developer switched off Settings › Let agents use apps on this Mac, so no app can be used. " +
  MACHINE_REFUSAL_NEXT.SETTING;

const APPS_SWITCHED_OFF: MachineCommandRefusal = { refused: `Not run: ${APPS_OFF_WORDS}` };

const APP_DECLINED: MachineCommandRefusal = {
  refused: `Not run: the developer declined to let agents use this app. ${MACHINE_REFUSAL_NEXT.DECLINED}`,
  outcome: MACHINE_REFUSAL.DECLINED,
};

const APP_UNANSWERED: MachineCommandRefusal = {
  refused:
    "Not run: the developer did not answer in time whether agents may use this app. " +
    MACHINE_REFUSAL_NEXT.UNANSWERED,
  outcome: MACHINE_REFUSAL.UNANSWERED,
};

function neverOffered(app: string): MachineCommandRefusal {
  return {
    refused:
      `Not run: agents are never offered ${app}, as with terminals, password managers, System Settings, and ${PRODUCT_NAME}. ` +
      MACHINE_REFUSAL_NEXT.WITHOUT,
  };
}

const ACTION_NEEDS = {
  [COMPUTER_ACTION.LIST_APPS]: [],
  [COMPUTER_ACTION.GET_APP_STATE]: [
    COMPUTER_PERMISSION.SCREEN_RECORDING,
    COMPUTER_PERMISSION.ACCESSIBILITY,
  ],
  [COMPUTER_ACTION.CLICK]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.TYPE_TEXT]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.PRESS_KEY]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.SCROLL]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.DRAG]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.SET_VALUE]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.PERFORM_SECONDARY_ACTION]: [COMPUTER_PERMISSION.ACCESSIBILITY],
  [COMPUTER_ACTION.RECORD]: [COMPUTER_PERMISSION.SCREEN_RECORDING],
  [COMPUTER_ACTION.STOP_RECORDING]: [],
} as const satisfies Record<ComputerAction, readonly ComputerPermission[]>;

function granted(permissions: ComputerPermissions, permission: ComputerPermission): boolean {
  return permission === COMPUTER_PERMISSION.SCREEN_RECORDING
    ? permissions.screenRecording
    : permissions.accessibility;
}

function permissionsMissing(
  missing: readonly [ComputerPermission, ...ComputerPermission[]],
): MachineCommandRefusal {
  const names = computerPermissionsNamed(missing);

  return {
    refused:
      `Not run: ${PRODUCT_NAME} on the developer's Mac needs ${names}, which they turn on in ` +
      `${PRODUCT_NAME}'s Settings › This Mac. Mention this when you next write to them. ` +
      MACHINE_REFUSAL_NEXT.LATER,
    missingPermissions: missing,
  };
}

function nothingCaptured(app: string): MachineCommandRefusal {
  return {
    refused: `Not run: ${app}'s window could not be captured. Read it again with get_app_state.`,
  };
}

const UNEXPECTED_ANSWER: MachineCommandRefusal = {
  refused: "Not run: the computer-use helper answered something else.",
};

type PinnedApp = ComputerAppPin & { readonly app?: string };

function pinOf(app: ComputerApp, pid: number | undefined): PinnedApp {
  if (app.bundleId !== undefined) return { app: app.bundleId, pin_bundle_id: app.bundleId };

  return pid === undefined ? {} : { pin_pid: pid };
}

const isSendable = Schema.is(machineCommandResultSchema);

const SETTLE_ENVELOPE_BYTES = 128;

const encoder = new TextEncoder();

function sendable(result: MachineCommandResult): MachineCommandResult {
  if (!isSendable(result)) return UNEXPECTED_ANSWER;
  const bytes = encoder.encode(JSON.stringify(result)).byteLength + SETTLE_ENVELOPE_BYTES;

  return bytes <= MACHINE_COMMAND_BOUNDS.MAX_RESULT_BYTES ? result : UNEXPECTED_ANSWER;
}

function computerResult(answer: ComputerHelperAnswer, app?: ComputerApp): MachineCommandResult {
  if ("outcome" in answer) {
    if ("shots" in answer.outcome && !answer.outcome.shots.some((shot) => shot.jpeg !== "")) {
      return nothingCaptured(answer.outcome.app.name);
    }

    const outcome =
      "done" in answer.outcome && app !== undefined ? { ...answer.outcome, app } : answer.outcome;

    return { computer: outcome };
  }

  if ("failure" in answer) return { refused: `Not run: ${answer.message}` };

  return UNEXPECTED_ANSWER;
}

const RECORDING_UNSENT: MachineCommandRefusal = {
  refused:
    "Not run: the recording could not be sent up from the developer's Mac just now; call " +
    "stop_recording again.",
};

const NO_RECORDING: MachineCommandResult = { computer: { unrecorded: RECORDING_FAILURE.NONE } };

const NOT_OWNER_WORDS = "no recording of this conversation runs: start one with record.";

interface RecordingOwner {
  readonly userId: string;
  readonly conversationId: string;
}

interface CursorHolder {
  readonly userId: string;
  readonly agentId: string | undefined;
}

const CANNOT_RUN: MachineCommandRefusal = {
  refused:
    `Not run: ${PRODUCT_NAME} on the developer's Mac cannot run this kind of command; updating ${PRODUCT_NAME} there ` +
    "may let it.",
};

const ICON_UNREAD: MachineCommandRefusal = {
  refused: "Not drawn: the Mac's helper could not describe the app.",
};

const NO_HOME: MacShellResult = {
  exitCode: null,
  stdout: "",
  stderr: "Could not start the command: this Mac names no home folder.",
  truncated: false,
  timedOut: false,
};

const macShell = Effect.gen(function* () {
  const environment = yield* Environment;
  const home = yield* Effect.orDie(Config.option(Config.String(VARIABLE.HOME)).parse(environment));

  const shell = yield* Effect.orDie(
    Config.withDefault(Config.String(VARIABLE.SHELL), DEFAULT_SHELL).parse(environment),
  );

  return Option.map(home, (folder): MacShell => ({ path: shell, home: folder }));
});

export function composeMachineCommands(
  dependencies: MachineCommandsDependencies,
): Effect.Effect<
  MachineCommandsComposer,
  never,
  | Environment
  | Reporter
  | ChildProcessSpawner.ChildProcessSpawner
  | HttpClient.HttpClient
  | Scope.Scope
> {
  return Effect.gen(function* () {
    const { report } = yield* Reporter;
    const shell = yield* macShell;
    const services = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner>();
    const http = yield* HttpClient.HttpClient;
    const { kernel, account, mode, allowAlways, client, computer } = dependencies;
    const allowedOnce = new Map<string, Set<string>>();
    let alwaysAllowed: readonly string[] = [];
    let recordingOwner: RecordingOwner | undefined;
    const cursorHolders = new Map<string | undefined, CursorHolder>();
    let cursorWatches: FiberMap.FiberMap<string> | undefined;

    const asks = new Map<string, HeldAsk>();

    const landedAsks = yield* SubscriptionRef.make<ReadonlySet<string>>(new Set());

    const joined = yield* SubscriptionRef.make<Joined | undefined>(undefined);

    let errands: FiberSet.FiberSet | undefined;

    const errand = (effect: Effect.Effect<unknown>) =>
      errands === undefined ? Effect.void : Effect.asVoid(FiberSet.run(errands, effect));

    const askedOfService = <A extends object>(
      call: Effect.Effect<A, never, HttpClient.HttpClient>,
    ): Effect.Effect<Exclude<A, { readonly failure: unknown }> | undefined> =>
      asked(call).pipe(
        Effect.flatMap((answer) =>
          isFailed(answer)
            ? Effect.fail(answer)
            : // SAFETY: an answer that is no failure is one of the call's own answers, which a generic narrowing does not carry.
              Effect.succeed(answer as Exclude<A, { readonly failure: unknown }>),
        ),
        Effect.retry(ASK_CALL_RETRY),
        Effect.option,
        Effect.map(Option.getOrUndefined),
      );

    const setPosted = (id: string, landed: boolean) =>
      SubscriptionRef.update(landedAsks, (ids) => {
        const next = new Set(ids);

        if (landed) next.add(id);
        else next.delete(id);

        return next;
      });

    const tellAsks = () =>
      kernel.emit(
        GATEWAY_EVENT.MACHINE_COMMAND_ASKS_CHANGED,
        carried({ asks: [...asks.values()].map((held) => held.ask) }),
      );

    const consent = (
      shown: (times: { readonly askedAt: number; readonly expiresAt: number }) => MachineCommandAsk,
      userId: string,
      closesAt: number,
    ): Effect.Effect<Answered | undefined> =>
      Effect.gen(function* () {
        const ask = shown({ askedAt: kernel.now(), expiresAt: closesAt });
        const decided = yield* Deferred.make<Answered>();
        const now = yield* Clock.currentTimeMillis;
        const deviceId = joinedAs(yield* SubscriptionRef.get(joined), userId);
        const landed = deviceId === undefined ? undefined : yield* Deferred.make<boolean>();
        const held: HeldAsk = { ask, userId, decided };

        if (landed !== undefined) held.posted = landed;
        asks.set(ask.id, held);
        tellAsks();

        if (deviceId !== undefined && landed !== undefined) {
          const windowSeconds = Math.min(
            MACHINE_ASK_BOUNDS.MAX_WINDOW_SECONDS,
            Math.max(1, Math.ceil((closesAt - now) / 1000)),
          );

          yield* errand(
            Effect.gen(function* () {
              const stands = yield* askedOfService(
                client.postAsk({ id: ask.id, deviceId, subject: subjectOf(ask), windowSeconds }),
              );

              if (stands !== undefined) yield* setPosted(ask.id, true);
              yield* Deferred.succeed(landed, stands !== undefined);

              if (stands?.answer !== undefined) {
                yield* Deferred.succeed(decided, answeredOf(stands.answer));
              }
            }),
          );
        }

        const lettingGo = Effect.sync(() => {
          asks.delete(ask.id);
          tellAsks();
        });

        const answer = yield* Deferred.await(decided).pipe(
          Effect.timeoutOption(Duration.millis(Math.max(0, closesAt - now))),
          Effect.map(Option.getOrUndefined),
          Effect.onInterrupt(() =>
            Effect.andThen(
              lettingGo,
              landed === undefined ? Effect.void : errand(ended(ask.id, landed, false)),
            ),
          ),
        );

        yield* lettingGo;

        if (landed === undefined) return answer;
        const beat = yield* ended(ask.id, landed, answer !== undefined);

        return answer ?? beat;
      });

    const ended = (id: string, landed: Deferred.Deferred<boolean>, answered: boolean) =>
      Effect.gen(function* () {
        const later = Effect.andThen(Deferred.await(landed), (late) =>
          Effect.andThen(
            setPosted(id, false),
            !late
              ? Effect.void
              : answered
                ? askedOfService(client.closeAsk(id))
                : askedOfService(client.lapseAsk(id)),
          ),
        );

        const up = yield* Effect.timeoutOption(Deferred.await(landed), POST_WITHIN).pipe(
          Effect.onInterrupt(() => errand(later)),
        );

        if (Option.isNone(up)) {
          yield* errand(later);

          return undefined;
        }

        yield* setPosted(id, false);

        if (!up.value) return undefined;

        if (answered) {
          yield* errand(askedOfService(client.closeAsk(id)));

          return undefined;
        }

        const lapsed = yield* askedOfService(client.lapseAsk(id));

        if (lapsed?.answer === undefined) return undefined;

        yield* errand(askedOfService(client.closeAsk(id)));

        return answeredOf(lapsed.answer);
      });

    const asksHeard = (rows: typeof MACHINE_ASKS_READ.rows.Type) =>
      Effect.forEach(machineAsksOfLiveRows(rows.asks), (line) => {
        const held = asks.get(line.id);

        return held === undefined || line.answer === undefined
          ? Effect.void
          : Effect.asVoid(Deferred.succeed(held.decided, answeredOf(line.answer)));
      });

    const withdrawnAs =
      (id: string, refusal: MachineCommandRefusal) =>
      <A>(wait: Effect.Effect<A>): Effect.Effect<A> =>
        wait.pipe(
          Effect.onInterrupt(() =>
            settled(id, refusal).pipe(Effect.timeoutOption(WITHDRAWN_SETTLE), Effect.asVoid),
          ),
        );

    const withdrawOtherAccounts = Effect.gen(function* () {
      const signedIn = dependencies.accountId();

      for (const held of asks.values()) {
        if (held.userId !== signedIn) yield* Deferred.interrupt(held.decided);
      }
    });

    const asked = <A>(call: Effect.Effect<A, never, HttpClient.HttpClient>) =>
      Effect.provideService(call, HttpClient.HttpClient, http);

    const ran = (command: MachineCommandRead): Effect.Effect<MachineCommandResult> => {
      if (!isMacShellCommand(command)) return Effect.succeed(CANNOT_RUN);

      return Option.match(shell, {
        onNone: () => Effect.succeed(NO_HOME),
        onSome: (where) => runMachineCommand(command, where),
      }).pipe(Effect.provideContext(services));
    };

    const settled = (id: string, result: MachineCommandResult) =>
      Effect.asVoid(asked(client.settle(id, result)));

    const run = (command: MachineCommandRead) =>
      Effect.flatMap(ran(command), (result) => settled(command.id, result));

    const decided = (command: MachineCommandRead, userId: string) =>
      Effect.gen(function* () {
        if (isMacAppIconCommand(command)) return yield* iconDrawn(command);

        if (isMacComputerCommand(command)) return yield* used(command, userId);
        const how = yield* mode;

        if (how === MACHINE_COMMAND_MODE.NEVER && isMacShellCommand(command)) {
          return yield* settled(command.id, COMMANDS_NEVER);
        }

        if (how !== MACHINE_COMMAND_MODE.ASK || !isMacShellCommand(command)) {
          return yield* run(command);
        }

        const runs = Duration.toMillis(Duration.seconds(command.timeoutSeconds));

        const deadline =
          (yield* Clock.currentTimeMillis) +
          Duration.toMillis(Duration.seconds(machineAskSeconds(command.timeoutSeconds))) +
          runs;

        const answer = yield* Effect.interruptible(
          consent(
            (times) => ({ id: command.id, command: command.command, ...times }),
            userId,
            deadline - runs,
          ),
        ).pipe(withdrawnAs(command.id, UNANSWERED));

        if (answer === undefined) return yield* settled(command.id, UNANSWERED);
        const { decision, note } = answer;

        if (decision === MACHINE_COMMAND_DECISION.DENY) {
          return yield* settled(command.id, declinedWith(DECLINED, note));
        }

        if (dependencies.accountId() !== userId) return yield* settled(command.id, ACCOUNT_CHANGED);

        if (decision === MACHINE_COMMAND_DECISION.ALLOW_ALWAYS && !(yield* allowAlways)) {
          report("the Always allow setting could not be saved; the next command asks again");
        }

        const left = Math.ceil((deadline - (yield* Clock.currentTimeMillis)) / 1000);

        if (left < 1) return yield* settled(command.id, UNANSWERED);
        yield* run({ ...command, timeoutSeconds: Math.min(command.timeoutSeconds, left) });
      });

    const appAllowed = (
      use: MacComputerUse,
      command: MacComputerCommand & { readonly action: { readonly app: string } },
      userId: string,
      closesAt: number,
    ): Effect.Effect<
      MachineCommandRefusal | { readonly app: ComputerApp; readonly pin: PinnedApp }
    > =>
      Effect.gen(function* () {
        const named = yield* use.helper.ask(
          { op: COMPUTER_HELPER_OP.DESCRIBE_APP, app: command.action.app },
          DESCRIBE_WITHIN,
        );

        if ("failure" in named) return { refused: `Not run: ${named.message}` };

        if (!("described" in named)) {
          return { refused: "Not run: the computer-use helper answered something else." };
        }

        const app = named.described;

        if (app.refused) return neverOffered(app.name);
        const pin = pinOf(app, named.pid);
        const key = app.bundleId ?? app.name;
        const allowed = yield* use.allowedApps;

        for (const removed of alwaysAllowed.filter((each) => !allowed.includes(each))) {
          for (const once of allowedOnce.values()) once.delete(removed);
        }

        alwaysAllowed = allowed;

        if (allowed.includes(key) || allowedOnce.get(command.conversationId)?.has(key) === true) {
          return { app, pin };
        }

        const asked = {
          id: command.id,
          app: {
            name: app.name,
            ...(app.bundleId === undefined ? undefined : { bundleId: app.bundleId }),
            ...(app.iconPng === undefined ? undefined : { iconPng: app.iconPng }),
          },
          ...(command.agentId === undefined ? undefined : { agentId: command.agentId }),
        };

        const answer = yield* Effect.interruptible(
          consent((times) => ({ ...asked, ...times }), userId, closesAt),
        ).pipe(withdrawnAs(command.id, APP_UNANSWERED));

        if (answer === undefined) return APP_UNANSWERED;
        const { decision, note } = answer;

        if (decision === MACHINE_COMMAND_DECISION.DENY) return declinedWith(APP_DECLINED, note);

        if (dependencies.accountId() !== userId) return ACCOUNT_CHANGED;
        const always = decision === MACHINE_COMMAND_DECISION.ALLOW_ALWAYS;

        if (always && (yield* use.allowApp(key))) {
          alwaysAllowed = [...alwaysAllowed, key];

          return { app, pin };
        }

        if (always) report("an app's Always allow could not be saved; the next agent asks again");
        allowedOnce.set(
          command.conversationId,
          new Set([...(allowedOnce.get(command.conversationId) ?? []), key]),
        );

        return { app, pin };
      });

    const lacking = (
      use: MacComputerUse,
      op: ComputerAction,
    ): Effect.Effect<MachineCommandRefusal | undefined> => {
      const needs: readonly ComputerPermission[] = ACTION_NEEDS[op];

      if (needs.length === 0) return Effect.succeed(undefined);

      return Effect.map(
        use.helper.ask({ op: COMPUTER_HELPER_OP.PERMISSIONS }, DESCRIBE_WITHIN),
        (answer) => {
          if ("failure" in answer) return { refused: `Not run: ${answer.message}` };

          if (!("permissions" in answer)) return UNEXPECTED_ANSWER;
          const [first, ...rest] = needs.filter((need) => !granted(answer.permissions, need));

          return first === undefined ? undefined : permissionsMissing([first, ...rest]);
        },
      );
    };

    const iconDrawn = (command: MacAppIconCommand) =>
      Effect.gen(function* () {
        if (computer === undefined) return yield* settled(command.id, CANNOT_RUN);

        if (!(yield* computer.enabled)) return yield* settled(command.id, APPS_SWITCHED_OFF);

        const stillLet = Effect.map(computer.enabled, (on) => (on ? undefined : APPS_OFF_WORDS));

        const named = yield* computer.helper.ask(
          { op: COMPUTER_HELPER_OP.DESCRIBE_APP, app: command.app },
          DESCRIBE_WITHIN,
          stillLet,
        );

        if ("described" in named) {
          const { iconPng } = named.described;

          return yield* settled(command.id, { appIcon: iconPng === undefined ? {} : { iconPng } });
        }

        const missing = "failure" in named && named.failure === COMPUTER_HELPER_FAILURE.NOT_FOUND;

        return yield* settled(command.id, missing ? { appIcon: {} } : ICON_UNREAD);
      });

    const used = (command: MacComputerCommand, userId: string) =>
      Effect.gen(function* () {
        if (computer === undefined) return yield* settled(command.id, CANNOT_RUN);

        if (!(yield* computer.enabled)) return yield* settled(command.id, APPS_SWITCHED_OFF);
        const runs = Duration.toMillis(Duration.seconds(command.timeoutSeconds));

        const deadline =
          (yield* Clock.currentTimeMillis) +
          Duration.toMillis(Duration.seconds(machineAskSeconds(command.timeoutSeconds))) +
          runs;

        const { action } = command;
        const owner: RecordingOwner = { userId, conversationId: command.conversationId };
        const stops = action.op === COMPUTER_ACTION.STOP_RECORDING;

        const owns = () =>
          recordingOwner?.userId === owner.userId &&
          recordingOwner.conversationId === owner.conversationId;

        if (stops && !owns()) return yield* settled(command.id, NO_RECORDING);

        const missing = yield* lacking(computer, action.op);

        if (missing !== undefined) return yield* settled(command.id, missing);
        let app: ComputerApp | undefined;
        const cursor = cursorOwnerOf(command.agentId);
        let request: ComputerHelperRequest = { ...action, ...cursor };

        if ("app" in action) {
          const allowed = yield* appAllowed(
            computer,
            { ...command, action },
            userId,
            deadline - runs,
          );

          if ("refused" in allowed) return yield* settled(command.id, allowed);
          app = allowed.app;
          request = { ...action, ...allowed.pin, ...cursor };
        }

        const left = deadline - (yield* Clock.currentTimeMillis);

        if (left < 1000) return yield* settled(command.id, APP_UNANSWERED);

        if (!(yield* computer.enabled)) return yield* settled(command.id, APPS_SWITCHED_OFF);

        const stillLet = Effect.map(computer.enabled, (on) => {
          if (!on) return APPS_OFF_WORDS;

          return stops && !owns() ? NOT_OWNER_WORDS : undefined;
        });

        if (!STILL_CURSOR.has(action.op)) yield* heldBy({ userId, agentId: command.agentId });

        const answer = yield* computer.helper.ask(
          request,
          Duration.millis(Math.min(runs, left)),
          stillLet,
        );

        if ("recording" in answer)
          return yield* settled(command.id, yield* posted(command.id, answer.recording));

        if (
          action.op === COMPUTER_ACTION.RECORD &&
          "outcome" in answer &&
          "done" in answer.outcome
        ) {
          recordingOwner = owner;
        }

        yield* settled(command.id, sendable(computerResult(answer, app)));
      });

    const cursorOwnerOf = (agentId: string | undefined): ComputerCursorOwner => {
      if (agentId === undefined) return {};
      const name = dependencies.agentName?.(agentId);

      return name === undefined
        ? { cursor_agent: agentId }
        : { cursor_agent: agentId, cursor_name: name };
    };

    const heldBy = (holder: CursorHolder) =>
      Effect.gen(function* () {
        const held = cursorHolders.get(holder.agentId);

        if (held?.userId === holder.userId) return;
        cursorHolders.set(holder.agentId, holder);
        const { turnEnded } = dependencies;

        if (cursorWatches === undefined || holder.agentId === undefined || turnEnded === undefined)
          return;

        yield* FiberMap.run(
          cursorWatches,
          holder.agentId,
          Effect.andThen(turnEnded(holder.agentId), released(holder)),
        );
      });

    const released = (holder: CursorHolder) =>
      Effect.gen(function* () {
        if (cursorHolders.get(holder.agentId) !== holder || computer === undefined) return;
        cursorHolders.delete(holder.agentId);

        const free = Effect.sync(() =>
          cursorHolders.has(holder.agentId) ? CURSOR_TAKEN_WORDS : undefined,
        );

        yield* computer.helper.ask(
          { op: COMPUTER_HELPER_OP.RELEASE_CURSOR, ...cursorOwnerOf(holder.agentId) },
          RELEASE_WITHIN,
          free,
        );
      });

    const posted = (id: string, recording: ComputerHelperRecording) =>
      Effect.map(asked(client.postRecording(id, recording.mp4)), (answer): MachineCommandResult => {
        if ("failure" in answer) return RECORDING_UNSENT;
        const { seconds, width, height } = recording;

        return {
          computer: { recorded: { seconds, width, height, byteCount: base64Bytes(recording.mp4) } },
        };
      });

    const gateFor = Effect.gen(function* () {
      const userId = dependencies.accountId();

      if (userId === undefined || !kernel.runMode.sendsNetwork || !account.capabilitiesActive()) {
        return undefined;
      }

      const shell = (yield* mode) !== MACHINE_COMMAND_MODE.NEVER;
      const apps = computer !== undefined && (yield* computer.enabled);

      return shell || apps ? { userId, shell, apps } : undefined;
    });

    const gate = yield* SubscriptionRef.make<GateStanding | undefined>(undefined);
    let moves = 0;

    const gateMoved = Effect.flatMap(gateFor, (now) =>
      Effect.map(SubscriptionRef.getAndSet(gate, now), (was) => {
        if (was?.userId !== now?.userId || (was?.shell === true && now?.shell === false)) {
          moves += 1;
        }
      }),
    );

    const opened = SubscriptionRef.changes(gate).pipe(
      Stream.filter((now) => now !== undefined),
      Stream.runHead,
    );

    const left = (standing: GateStanding) =>
      SubscriptionRef.changes(gate).pipe(
        Stream.filter((now) => !sameGate(now, standing)),
        Stream.runHead,
      );

    const claimed = (
      running: FiberSet.FiberSet,
      userId: string,
      device: string | undefined,
      command: MachineCommandRead,
    ) =>
      Effect.gen(function* () {
        const answer = yield* asked(client.claim(command.id, device)).pipe(
          Effect.repeat({
            schedule: Schedule.spaced(CLAIM_RETRY.every),
            times: CLAIM_RETRY.times,
            until: (granted) =>
              !("failure" in granted) ||
              granted.failure !== MACHINE_COMMAND_CALL_FAILURE.UNANSWERED,
          }),
        );

        if ("failure" in answer) return;
        const { command: granted } = answer;

        if ((yield* gateFor)?.userId !== userId) {
          yield* asked(client.settle(granted.id, SWITCHED_OFF));

          return;
        }

        yield* FiberSet.run(running, decided(granted, userId));
      }).pipe(Effect.uninterruptible);

    const seal = (
      standing: GateStanding,
      device: string | undefined,
      poll: boolean,
      after?: string,
    ) =>
      asked(
        client.liveRead(
          MACHINE_COMMANDS_READ,
          {
            userId: standing.userId,
            kinds: machineCommandKindsQuery(kindsOf(standing)),
            ...(device === undefined ? undefined : { device }),
          },
          poll ? { after } : undefined,
        ),
      );

    const presence = (standing: GateStanding, device: string | undefined) =>
      Effect.gen(function* () {
        for (;;) {
          yield* asked(client.listening(kindsOf(standing), device));
          yield* Effect.sleep(LISTENING_EVERY);
        }
      });

    const tellDevice = Effect.gen(function* () {
      const userId = dependencies.accountId();

      const now =
        userId === undefined ? undefined : joinedAs(yield* SubscriptionRef.get(joined), userId);

      kernel.emit(
        GATEWAY_EVENT.MACHINE_COMMAND_DEVICE_CHANGED,
        carried(now === undefined ? {} : { deviceId: now }),
      );
    });

    const rejoined = (userId: string, device: string | undefined) =>
      SubscriptionRef.changes(joined).pipe(
        Stream.filter((now) => joinedAs(now, userId) !== device),
        Stream.runHead,
      );

    const appNamed = (use: MacComputerUse, bundleId: string) =>
      Effect.map(
        use.helper.ask({ op: COMPUTER_HELPER_OP.DESCRIBE_APP, app: bundleId }, DESCRIBE_WITHIN),
        (named): AppNaming => {
          if (!("described" in named)) {
            return {
              app: { bundleId, name: bundleId },
              stands: !("failure" in named) || named.failure !== COMPUTER_HELPER_FAILURE.FAILED,
            };
          }

          const { name, iconPng } = named.described;

          return {
            app: { bundleId, name, ...(iconPng === undefined ? undefined : { iconPng }) },
            stands: true,
          };
        },
      );

    const reconciled = (device: MachineCommandsDevice) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        if (userId === undefined || !kernel.runMode.sendsNetwork || !account.capabilitiesActive())
          return;
        const standing = yield* SubscriptionRef.get(joined);
        const here = yield* device.settings;

        if (standing?.userId === userId) {
          if (standing.pending !== undefined) {
            if (
              sameSettings(here, standing.pending) ||
              (yield* device.applySettings(standing.pending))
            ) {
              return yield* SubscriptionRef.set(joined, { ...standing, pending: undefined });
            }

            return yield* Effect.sleep(DEVICE_LOOK_EVERY);
          }

          if (sameSettings(here, standing.settings)) return;
          const saved = yield* asked(client.saveDeviceSettings(standing.deviceId, here));

          if ("failure" in saved) return;
          yield* SubscriptionRef.set(joined, { ...standing, settings: here });

          return;
        }

        const machine = yield* device.machine;

        const joinAs = (deviceId: string) =>
          Effect.map(asked(client.join({ deviceId, ...machine, settings: here })), (answer) => ({
            deviceId,
            answer,
          }));

        let attempt = yield* joinAs(yield* device.idFor(userId));

        if (
          "failure" in attempt.answer &&
          attempt.answer.failure === MACHINE_COMMAND_CALL_FAILURE.NOT_FOUND
        ) {
          attempt = yield* joinAs(yield* device.renewFor(userId));
        }

        const { deviceId, answer } = attempt;

        if ("failure" in answer || dependencies.accountId() !== userId) return;

        if (
          !sameSettings(here, answer.settings) &&
          !(yield* device.applySettings(answer.settings))
        ) {
          return yield* Effect.sleep(DEVICE_LOOK_EVERY);
        }

        yield* SubscriptionRef.set(joined, { userId, deviceId, settings: answer.settings });
      });

    const heard = (device: MachineCommandsDevice, from: Joined, service: MachineDeviceSettings) =>
      Effect.gen(function* () {
        const standing = yield* SubscriptionRef.get(joined);

        if (
          dependencies.accountId() !== from.userId ||
          standing?.userId !== from.userId ||
          standing.deviceId !== from.deviceId ||
          (sameSettings(standing.settings, service) && standing.pending === undefined)
        )
          return;

        const taken =
          sameSettings(yield* device.settings, service) || (yield* device.applySettings(service));

        yield* SubscriptionRef.set(joined, {
          ...standing,
          settings: service,
          pending: taken ? undefined : service,
        });
      });

    const unjoined = (from: Joined) =>
      SubscriptionRef.changes(joined).pipe(
        Stream.filter((now) => now?.userId !== from.userId || now.deviceId !== from.deviceId),
        Stream.runHead,
      );

    const settingsFollowed = (
      take: (from: Joined, service: MachineDeviceSettings) => Effect.Effect<void>,
    ) =>
      Effect.forever(
        Effect.gen(function* () {
          const from = yield* SubscriptionRef.get(joined);

          if (from === undefined) {
            return yield* Effect.asVoid(
              SubscriptionRef.changes(joined).pipe(
                Stream.filter((now) => now !== undefined),
                Stream.runHead,
              ),
            );
          }

          // Note that the machines are followed by sync id, so the first is asked whole with the id to read past next, and each answer that moved them is whole (`WHOLE_ON_MOVE`); one past the id that moved nothing names no machine, which leaves the settings as they stand.
          const read = (after?: string, _cursor?: string, sync?: string) =>
            asked(
              client.liveRead(
                MACHINES_READ,
                { userId: from.userId, ...(sync === undefined ? undefined : { sync }) },
                after === undefined ? undefined : { after },
              ),
            );

          const sealed = yield* read(undefined, undefined, "");

          if ("failure" in sealed) {
            return yield* Effect.raceFirst(
              waitOrRegained(LIVE_RESTART),
              Effect.asVoid(unjoined(from)),
            );
          }

          const rows = decodedLiveRows({ poll: read }, sealed, MACHINES_READ.rows);

          const following = Stream.runForEach(rows, (now) => {
            const service = heardSettings(now, from.deviceId);

            return service === undefined ? Effect.void : take(from, service);
          }).pipe(Effect.catch(() => waitOrRegained(LIVE_RESTART)));

          yield* Effect.raceFirst(following, Effect.asVoid(unjoined(from)));
        }),
      );

    const asksFollowed = Effect.forever(
      Effect.gen(function* () {
        const from = yield* SubscriptionRef.get(joined);

        if (from === undefined || (yield* SubscriptionRef.get(landedAsks)).size === 0) {
          return yield* Effect.asVoid(
            Stream.runHead(
              Stream.filter(
                Stream.zipLatest(
                  SubscriptionRef.changes(joined),
                  SubscriptionRef.changes(landedAsks),
                ),
                ([now, ids]) => now !== undefined && ids.size > 0,
              ),
            ),
          );
        }

        const read = (after?: string) =>
          asked(
            client.liveRead(
              MACHINE_ASKS_READ,
              { userId: from.userId },
              after === undefined ? undefined : { after },
            ),
          );

        const sealed = yield* read();

        const done = Effect.raceFirst(
          Effect.asVoid(unjoined(from)),
          Effect.asVoid(
            Stream.runHead(
              Stream.filter(SubscriptionRef.changes(landedAsks), (ids) => ids.size === 0),
            ),
          ),
        );

        if ("failure" in sealed) return yield* Effect.raceFirst(waitOrRegained(LIVE_RESTART), done);
        const rows = decodedLiveRows({ poll: read }, sealed, MACHINE_ASKS_READ.rows);

        yield* Effect.raceFirst(
          Stream.runForEach(rows, asksHeard).pipe(Effect.catch(() => waitOrRegained(LIVE_RESTART))),
          done,
        );
      }),
    );

    const looksPosted = (use: MacComputerUse) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        if (userId === undefined || !kernel.runMode.sendsNetwork || !account.capabilitiesActive())
          return;
        const standing = yield* SubscriptionRef.get(joined);

        if (standing?.userId !== userId || !(yield* use.offered)) return;
        const apps = standing.settings.alwaysAllowedApps;

        if (standing.looks !== undefined && sameApps(standing.looks, apps)) return;
        const named = yield* Effect.forEach(apps, (bundleId) => appNamed(use, bundleId));

        if (!(yield* use.offered)) return;
        const looks = postedLooks(named.map(({ app }) => app));
        const saved = yield* asked(client.saveDeviceAppLooks(standing.deviceId, looks));

        if ("failure" in saved) return;
        const held = named.every(({ stands }) => stands) ? apps : undefined;

        yield* SubscriptionRef.update(joined, (now) =>
          now === standing ? { ...standing, looks: held } : now,
        );
      });

    const followed = (
      running: FiberSet.FiberSet,
      claims: FiberSet.FiberSet,
      standing: GateStanding,
      device: string | undefined,
      first: MachineCommandsLiveAnswer,
    ) =>
      Effect.suspend(() => {
        const { userId } = standing;
        let tried = new Set<string>();

        const claimNew = (commands: readonly MachineCommandRead[]) =>
          Effect.gen(function* () {
            const fresh = commands.filter((command) => !tried.has(command.id));
            tried = new Set(commands.map((command) => command.id));

            for (const command of fresh) {
              yield* FiberSet.run(claims, claimed(running, userId, device, command));
            }
          });

        const rows = decodedLiveRows(
          { poll: (after) => seal(standing, device, true, after) },
          first,
          MACHINE_COMMANDS_READ.rows,
        );

        const following = Stream.runForEach(rows, (read) =>
          claimNew(machineCommandsOfLiveRows(read)),
        );

        const follow = Effect.raceFirst(following, presence(standing, device)).pipe(
          Effect.catch(() => waitOrRegained(LIVE_RESTART)),
        );

        return Effect.raceFirst(
          follow,
          Effect.raceFirst(Effect.asVoid(left(standing)), Effect.asVoid(rejoined(userId, device))),
        );
      });

    let clearedAt = 0;

    const turn = (running: FiberSet.FiberSet, claims: FiberSet.FiberSet) =>
      Effect.gen(function* () {
        yield* withdrawOtherAccounts;

        if (moves !== clearedAt) {
          clearedAt = moves;
          allowedOnce.clear();
          recordingOwner = undefined;

          if (cursorWatches !== undefined) yield* FiberMap.clear(cursorWatches);
          yield* Effect.forEach([...cursorHolders.values()], released, { discard: true });

          yield* FiberSet.clear(running);

          if (moves !== clearedAt) return;
        }

        const standing = yield* SubscriptionRef.get(gate);

        if (standing === undefined) return yield* Effect.asVoid(opened);
        const device = joinedAs(yield* SubscriptionRef.get(joined), standing.userId);
        const sealed = yield* seal(standing, device, false);

        if ("failure" in sealed) {
          return yield* Effect.raceFirst(
            waitOrRegained(LIVE_RESTART),
            Effect.asVoid(left(standing)),
          );
        }

        yield* followed(running, claims, standing, device, sealed);
      });

    const lifetime = Effect.gen(function* () {
      const running = yield* FiberSet.make();
      const claims = yield* FiberSet.make();
      errands = yield* FiberSet.make();
      cursorWatches = yield* FiberMap.make<string>();
      const changes = yield* dependencies.changed;
      yield* gateMoved;
      yield* Effect.forkScoped(Stream.runForEach(changes, () => gateMoved));

      if (dependencies.device !== undefined) {
        const device = dependencies.device;

        const said = yield* Queue.unbounded<DeviceLook>();
        const again = () => LOOK_AGAIN;

        const looks = Stream.merge(
          Stream.succeed(LOOK_AGAIN),
          Stream.merge(
            Stream.merge(Stream.map(yield* dependencies.changed, again), Stream.fromQueue(said)),
            Stream.map(Stream.fromSchedule(Schedule.spaced(DEVICE_LOOK_EVERY)), again),
          ),
        );

        const look = (event: DeviceLook) =>
          event.kind === DEVICE_LOOK.HEARD
            ? heard(device, event.from, event.service)
            : Effect.andThen(
                Effect.andThen(reconciled(device), tellDevice),
                computer === undefined ? Effect.void : looksPosted(computer),
              );

        yield* Effect.forkScoped(
          Stream.runForEach(looks, (event) =>
            Effect.catchDefect(look(event), () =>
              Effect.sync(() => report("this Mac could not join as a device")),
            ),
          ),
        );

        yield* Effect.forkScoped(
          Effect.catchDefect(asksFollowed, () =>
            Effect.sync(() => report("this Mac could not follow its asks")),
          ),
        );

        yield* Effect.forkScoped(
          Effect.catchDefect(
            settingsFollowed((from, service) =>
              Effect.asVoid(Queue.offer(said, { kind: DEVICE_LOOK.HEARD, from, service })),
            ),
            () => Effect.sync(() => report("this Mac could not follow its settings")),
          ),
        );
      }

      const guarded = Effect.catchDefect(turn(running, claims), () =>
        Effect.andThen(
          Effect.sync(() => report("the Mac command read failed")),
          Effect.sleep(DIED_REST),
        ),
      );

      yield* Effect.forkScoped(Effect.forever(guarded));

      if (computer !== undefined) yield* askedAtSetUp(computer);
    });

    const setUp = (use: MacComputerUse) =>
      Effect.zipWith(use.offered, use.enabled, (offered, enabled) => offered && enabled);

    const askedAtSetUp = (use: MacComputerUse) =>
      Effect.gen(function* () {
        const changes = yield* dependencies.changed;
        let was = yield* setUp(use);
        yield* Effect.forkScoped(
          Stream.runForEach(changes, () =>
            Effect.gen(function* () {
              const now = yield* setUp(use);

              if (now && !was) yield* grantsAsked;
              was = now;
            }),
          ),
        );
      });

    const permissionsRead = (
      op: typeof COMPUTER_HELPER_OP.PERMISSIONS | typeof COMPUTER_HELPER_OP.REQUEST_PERMISSIONS,
    ): Effect.Effect<ComputerPermissions> => {
      if (computer === undefined) return Effect.succeed(NO_PERMISSIONS);

      return Effect.map(computer.helper.ask({ op }, DESCRIBE_WITHIN), (answer) =>
        "permissions" in answer ? answer.permissions : NO_PERMISSIONS,
      );
    };

    const permissionsAsked = (): Effect.Effect<ComputerPermissions, ActRefused> => {
      if (computer === undefined) return Effect.fail(new ActRefused({}));

      return Effect.flatMap(
        computer.helper.ask({ op: COMPUTER_HELPER_OP.REQUEST_PERMISSIONS }, DESCRIBE_WITHIN),
        (answer) =>
          "permissions" in answer
            ? Effect.succeed(answer.permissions)
            : Effect.fail(new ActRefused({})),
      );
    };

    const grantsAsked = Effect.flatMap(
      permissionsRead(COMPUTER_HELPER_OP.PERMISSIONS),
      (granted) =>
        granted.screenRecording && granted.accessibility
          ? Effect.void
          : Effect.asVoid(permissionsRead(COMPUTER_HELPER_OP.REQUEST_PERMISSIONS)),
    );

    const appsOnThisMac = (use: MacComputerUse): Effect.Effect<{ apps: readonly MacApp[] }> =>
      Effect.gen(function* () {
        if (!(yield* use.enabled)) return { apps: [] };
        const allowed = new Set(yield* use.allowedApps);
        const running = yield* use.helper.ask({ op: COMPUTER_ACTION.LIST_APPS }, DESCRIBE_WITHIN);

        const installed = yield* use.helper.ask(
          { op: COMPUTER_HELPER_OP.LIST_INSTALLED_APPS },
          DESCRIBE_WITHIN,
        );

        const listed = (answer: ComputerHelperAnswer, runs: boolean): readonly MacApp[] =>
          "outcome" in answer && "apps" in answer.outcome
            ? answer.outcome.apps
                .filter((app) => !app.refused)
                .map(({ name, bundleId, iconPng }) => ({
                  name,
                  ...(bundleId === undefined ? undefined : { bundleId }),
                  running: runs,
                  allowed: allowed.has(bundleId ?? name),
                  ...(iconPng === undefined ? undefined : { iconPng }),
                }))
            : [];

        const seen = new Set<string>();

        const apps = [...listed(running, true), ...listed(installed, false)].filter((app) => {
          const key = app.bundleId ?? app.name;
          const fresh = !seen.has(key);
          seen.add(key);

          return fresh;
        });

        return { apps };
      });

    const appIcon = (use: MacComputerUse, app: string) =>
      Effect.map(
        use.helper.ask({ op: COMPUTER_HELPER_OP.DESCRIBE_APP, app }, DESCRIBE_WITHIN),
        (named) =>
          "described" in named && named.described.iconPng !== undefined
            ? { iconPng: named.described.iconPng }
            : {},
      );

    const methods: PlatformConcernMethods<typeof HOST_PLATFORM_CONCERN.MACHINE_COMMANDS> = {};

    const computerUseStatus = Effect.map(
      permissionsRead(COMPUTER_HELPER_OP.PERMISSIONS),
      (permissions) => ({ permissions }),
    );

    const computerUse = yield* computerUseRead({
      status: computerUseStatus,
      accountId: dependencies.accountId,
      focus: dependencies.focus,
      held: dependencies.held,
      tell: liveTold(kernel.emit, MACHINE_COMMAND_FOLLOWS.COMPUTER_USE_STATUS_FOLLOW),
    });

    const acts: MachineCommandsComposer["acts"] = {
      MACHINE_COMMAND_ANSWER: ({ id, decision, note }) =>
        Effect.gen(function* () {
          const held = asks.get(id);

          if (held === undefined) return;
          const denied = decision === MACHINE_COMMAND_DECISION.DENY && note !== undefined;
          const given: Answered = denied ? { decision, note } : { decision };
          const landed = held.posted === undefined ? false : yield* Deferred.await(held.posted);

          if (!landed) return yield* Deferred.succeed(held.decided, given);

          const standing = yield* askedOfService(client.answerAsk({ id, ...given }));

          if (standing !== undefined) yield* Deferred.succeed(held.decided, answeredOf(standing));
        }),
      COMPUTER_USE_STATUS: () => computerUseStatus,
      COMPUTER_USE_STATUS_FOLLOW: {
        hold: ({ userId }) => computerUse.hold(userId),
        retry: ({ userId }) => computerUse.retry(userId),
      },
      COMPUTER_USE_APPS: () =>
        computer === undefined ? Effect.succeed({ apps: [] }) : appsOnThisMac(computer),
      COMPUTER_USE_APP_ICON: ({ app }) =>
        computer === undefined ? Effect.succeed({}) : appIcon(computer, app),
      COMPUTER_USE_ASK_PERMISSIONS: permissionsAsked,
    };

    return { methods, acts, lifetime } satisfies MachineCommandsComposer;
  });
}
