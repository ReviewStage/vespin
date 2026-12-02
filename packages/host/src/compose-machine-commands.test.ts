import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { MACHINE_COMMAND_CALL_FAILURE, MACHINE_COMMAND_NOT_CLAIMED } from "@repo/features";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { LIVE_POLL_URL, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { MACHINE_ASKS_READ, type MachineAsksLiveAnswer } from "@repo/features/machine-ask-live";
import type { MachineAskDecision, MachineAskRequest } from "@repo/features/machine-ask-wire";
import type { MachineCommandsLiveAnswer } from "@repo/features/machine-command-live";
import {
  type AllowedAppLook,
  COMPUTER_ACTION,
  type ComputerApp,
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
  MACHINE_REFUSAL,
  type MachineCommand,
  type MachineCommandKind,
  type MachineCommandMode,
  type MachineCommandResult,
  type MachineDeviceJoinRequest,
  type MachineDeviceSettings,
  machineCommandKindsRead,
  storedMachineCommandText,
} from "@repo/features/machine-command-wire";
import { MACHINES_READ, type MachinesLiveAnswer } from "@repo/features/machine-live";
import { GATEWAY_EVENT, type GatewayEventKind } from "@repo/gateway";
import { isRecord, type WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { ConfigProvider, Duration, Effect, Layer, Predicate, PubSub, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  composeMachineCommands,
  type MachineCommandClient,
  type MachineCommandsDependencies,
} from "./compose-machine-commands.js";
import {
  COMPUTER_HELPER_FAILURE,
  COMPUTER_HELPER_OP,
  type ComputerHelperRequest,
  type ComputerPermissions,
  type ComputerUseHelperSeam,
} from "./computer-use-helper.js";
import { Environment, reporterLayer } from "./effect/seams.js";
import { MACHINE_COMMAND_DECISION, type MachineCommandDecision } from "./machine-command-ask.js";
import { scriptedSpawner } from "./testing/scripted-spawner.js";

/**
 * The concern that runs on this Mac what the account's agents queue for it,
 * against a scripted service and spawner: the live read answered polled and
 * held until the rows move. With the setting on Never, or no account, the
 * service is never read; otherwise every read names the account and the
 * kinds this Mac runs, each command waiting is claimed by its id, the
 * earliest first, and run or refused by its kind, one queued later is heard
 * within the poll's hold, and the Mac says it listens every fifteen
 * seconds until the setting is switched to Never. Under Always allow a
 * command runs as claimed; under Ask every time it is told as an ask and
 * runs only once the developer allows it, Always allow writing the setting
 * too, while Deny, or no answer before the command's own timeout, answers
 * the call as not run, and one ask holds up neither the follow nor another.
 *
 * Synthetic commands and accounts throughout.
 */

/** The account signed in, which every live read names. */
const ACCOUNT = "user-mac";

const NOW = 1_800_000_000_000;

const COMMAND: MachineCommand = {
  id: "2f6a1c7e-9b3d-4e8f-a5c1-7d2e9b4f6a03",
  kind: MACHINE_COMMAND_KIND.SHELL,
  command: "node --version",
  timeoutSeconds: 60,
};

const AGENT = "5b1e0c2d-3f4a-4b5c-9d6e-7f8a9b0c1d2e";

const TERMINAL: ComputerApp = { name: "Terminal", bundleId: "com.apple.Terminal", refused: true };

const computerCommand = (
  id: string,
  conversationId: string,
  app: string,
  agentId?: string,
): MachineCommand => {
  const command = {
    id,
    kind: MACHINE_COMMAND_KIND.COMPUTER,
    conversationId,
    action: { op: COMPUTER_ACTION.CLICK, app, element_index: 3 },
    timeoutSeconds: 60,
  };

  return agentId === undefined ? command : { ...command, agentId };
};

/** A recording the helper stopped: ten seconds of a phone's screen, its MP4 six bytes in base64. */
const RECORDED = { seconds: 10, width: 603, height: 1311, mp4: "AAECAwQF" };

/** Both of the Mac's grants, as a Mac set up for computer use holds them. */
const GRANTED: ComputerPermissions = { screenRecording: true, accessibility: true };

/** The requests that are no action on an app: naming one, and reading the Mac's grants. */
const NO_ACTION: readonly string[] = [
  COMPUTER_HELPER_OP.DESCRIBE_APP,
  COMPUTER_HELPER_OP.PERMISSIONS,
];

/** The helper as a script: the apps it names, the grants it reads, every request it was asked, and each action answered done. */
function scriptedHelper(apps: readonly ComputerApp[], permissions = GRANTED) {
  const asked: ComputerHelperRequest[] = [];

  const helper: ComputerUseHelperSeam = {
    ask: (request) =>
      Effect.sync(() => {
        asked.push(request);

        if (request.op === COMPUTER_HELPER_OP.PERMISSIONS) {
          return { permissions };
        }

        if (request.op === COMPUTER_ACTION.STOP_RECORDING) return { recording: RECORDED };

        if (request.op !== COMPUTER_HELPER_OP.DESCRIBE_APP) return { outcome: { done: "pressed" } };
        const app = apps.find((each) => each.name === request.app || each.bundleId === request.app);

        return app === undefined
          ? { failure: COMPUTER_HELPER_FAILURE.NOT_FOUND, message: "No such app." }
          : { described: app };
      }),
  };

  return { helper, asked };
}

/** A call lost on its way, as a network fault loses one. */
const LOST_CALL = { failure: MACHINE_COMMAND_CALL_FAILURE.UNANSWERED } as const;

/** An ask that stands with no answer on it yet. */
const STANDS = {} satisfies { readonly answer?: never };

/** How often the scripted service looks again while it holds a poll, as the service does. */
const HOLD_LOOK = Duration.seconds(1);

/** Let every fiber the step woke run to where it waits. */
const settled = Effect.repeat(Effect.yieldNow, { times: 200 });

/**
 * The service with Realtime off, as a script: the commands still waiting,
 * each with when it was queued, answered polled, and a poll past where they
 * stood held until they move; a claim granted once per command; and every
 * read, presence, and result the Mac sent, as the service would observe it.
 */
function scriptedService(
  options: {
    readonly signedOut?: boolean;
    readonly unansweredClaims?: number;
    /** What happens as a claim is made, before the service grants it, such as the setting being switched off. */
    readonly duringClaim?: Effect.Effect<void>;
    /** The settings the service keeps for a device that joins, where it keeps any; none keeps what the join carries. */
    readonly deviceSettings?: MachineDeviceSettings;
    /** Whether a recording's video never reaches the service, as a network fault loses one. */
    readonly recordingUnsent?: boolean;
    /** Whether an ask's post never reaches the service, as a network fault loses one. */
    readonly askPostUnanswered?: boolean;
    /** How long an ask's post takes to land, as a slow network holds one. */
    readonly askPostTakes?: Duration.Input;
  } = {},
) {
  let unanswered = options.unansweredClaims ?? 0;
  const waiting: (MachineCommand & { readonly queuedAt: number })[] = [];
  let version = 0;
  const reads: { readonly userId: string; readonly kinds: readonly MachineCommandKind[] }[] = [];
  const claims: string[] = [];
  const beats: (readonly MachineCommandKind[])[] = [];
  /** The device each read, claim, and presence named, in order; none for one naming none. */
  const named: { readonly by: string; readonly device: string | undefined }[] = [];
  const joins: MachineDeviceJoinRequest[] = [];
  const savedSettings: MachineDeviceSettings[] = [];
  const postedLooks: (readonly AllowedAppLook[])[] = [];
  const settledResults = new Map<string, MachineCommandResult>();
  /** Each recording's video posted up, by its command's id, as base64. */
  const postedRecordings = new Map<string, string>();

  /** The asks a Mac posted, by their id, each with the answer that stands and whether it was said closed, as the service keeps them until taken down. */
  const asks = new Map<
    string,
    MachineAskRequest & { decision?: MachineAskDecision; note?: string; lapsed?: boolean }
  >();

  let asksVersion = 0;

  /** The answer standing on an ask, as the wire carries it; none while it waits. */
  const standingOf = (ask: { decision?: MachineAskDecision; note?: string }) => {
    if (ask.decision === undefined) return undefined;

    return ask.note === undefined
      ? { decision: ask.decision }
      : { decision: ask.decision, note: ask.note };
  };

  /** The first answer stands, and a later one is answered with it, as the service's store keeps it. */
  const answerAsk = (id: string, decision: MachineAskDecision, note?: string) => {
    const ask = asks.get(id);

    if (ask === undefined) return undefined;

    if (ask.decision === undefined) {
      ask.decision = decision;

      if (note !== undefined) ask.note = note;
      asksVersion += 1;
    }

    return standingOf(ask);
  };

  /** The account's asks as the service answers them. */
  const asksRead = (rows: boolean): MachineAsksLiveAnswer => ({
    url: LIVE_POLL_URL,
    queries: {
      asks: {
        capability: "",
        queryFingerprint: "",
        expiresAt: NOW,
        digest: String(asksVersion),
        ...(rows
          ? {
              rows: [...asks].map(([id, ask]) => ({
                id,
                deviceId: ask.deviceId,
                agentId: null,
                subject: ask.subject,
                askedAt: NOW,
                expiresAt: NOW,
                lapsed: ask.lapsed === true,
                decision: ask.decision ?? null,
                note: ask.note ?? null,
              })),
            }
          : undefined),
      },
    },
  });

  /** The settings the service keeps for each device that joined, by its id, as joins, writes, and changes made elsewhere leave them. */
  const kept = new Map<string, MachineDeviceSettings>();
  let machinesVersion = 0;

  const keep = (deviceId: string, settings: MachineDeviceSettings) => {
    kept.set(deviceId, settings);
    machinesVersion += 1;
  };

  /** The account's machines as the service answers them, each device that joined with the settings kept for it. */
  const machines = (rows: boolean): MachinesLiveAnswer => ({
    url: LIVE_POLL_URL,
    queries: {
      machines: {
        capability: "",
        queryFingerprint: "",
        expiresAt: NOW,
        digest: String(machinesVersion),
        ...(rows
          ? {
              rows: [...kept].map(([id, settings]) => ({
                id,
                name: "Studio",
                platform: DEVICE_PLATFORM.DARWIN,
                machineId: null,
                model: null,
                host: false,
                listening: true,
                commandMode: settings.commandMode,
                computerUse: settings.computerUse ?? null,
                alwaysAllowedApps: settings.alwaysAllowedApps,
                isDefault: false,
              })),
            }
          : undefined),
      },
    },
  });

  const answer = (rows: boolean): MachineCommandsLiveAnswer => ({
    url: LIVE_POLL_URL,
    queries: {
      commands: {
        capability: "",
        queryFingerprint: "",
        // A polled read is answered already expired, its expiry the service's now.
        expiresAt: NOW,
        digest: String(version),
        // A row is what the queue keeps: what a command asks, as one text.
        ...(rows
          ? {
              rows: waiting.map((command) => ({
                id: command.id,
                kind: command.kind,
                command: storedMachineCommandText(command),
                timeoutSeconds: command.timeoutSeconds,
                queuedAt: command.queuedAt,
              })),
            }
          : undefined),
      },
    },
  });

  const client: MachineCommandClient = {
    // SAFETY: the Mac's commands and the account's machines are the live reads the client is asked for, each answering the script's rows.
    liveRead: (<Read>(
      _read: Read,
      {
        userId,
        kinds,
        device,
      }: { readonly userId: string; readonly kinds?: string; readonly device?: string },
      poll?: { readonly after?: string | undefined },
    ) =>
      Effect.gen(function* () {
        const after = poll?.after;

        // The account's asks are followed while the Mac holds one up, held as the service holds them.
        if (_read === MACHINE_ASKS_READ) {
          for (let held = 0; after === String(asksVersion) && held < 25; held += 1) {
            yield* Effect.sleep(HOLD_LOOK);
          }

          return asksRead(after !== String(asksVersion));
        }

        // The account's machines are followed beside the commands, held as the service holds them.
        if (_read === MACHINES_READ) {
          for (let held = 0; after === String(machinesVersion) && held < 25; held += 1) {
            yield* Effect.sleep(HOLD_LOOK);
          }

          return machines(after !== String(machinesVersion));
        }

        reads.push({ userId, kinds: machineCommandKindsRead(kinds) });
        named.push({ by: "read", device });

        if (options.signedOut === true) return LIVE_SIGNED_OUT;

        for (let held = 0; after === String(version) && held < 25; held += 1) {
          yield* Effect.sleep(HOLD_LOOK);
        }

        return answer(after !== String(version));
      })) as MachineCommandClient["liveRead"],
    claim: (id, device) =>
      Effect.andThen(
        options.duringClaim ?? Effect.void,
        Effect.sync(() => {
          claims.push(id);
          named.push({ by: "claim", device });

          // A claim lost on its way, as a network fault loses one, reaches nothing.
          if (unanswered > 0) {
            unanswered -= 1;

            return { failure: MACHINE_COMMAND_CALL_FAILURE.UNANSWERED };
          }

          const at = waiting.findIndex((command) => command.id === id);

          if (at < 0) return MACHINE_COMMAND_NOT_CLAIMED;
          const [claimed] = waiting.splice(at, 1);
          version += 1;

          if (claimed === undefined) return MACHINE_COMMAND_NOT_CLAIMED;
          const { queuedAt: _queuedAt, ...command } = claimed;

          return { command };
        }),
      ),
    listening: (kinds, device) =>
      Effect.sync(() => {
        beats.push(kinds);
        named.push({ by: "presence", device });

        return { listening: true } as const;
      }),
    join: (request) =>
      Effect.sync(() => {
        joins.push(request);
        const settings = options.deviceSettings ?? request.settings;
        keep(request.deviceId, settings);

        return { settings };
      }),
    saveDeviceSettings: (deviceId, settings) =>
      Effect.sync(() => {
        savedSettings.push(settings);
        keep(deviceId, settings);

        return { saved: true } as const;
      }),
    saveDeviceAppLooks: (_deviceId, looks) =>
      Effect.sync(() => {
        postedLooks.push(looks);

        return { saved: true } as const;
      }),
    settle: (id, result) =>
      Effect.sync(() => {
        settledResults.set(id, result);

        return { settled: true } as const;
      }),
    postAsk: (request) =>
      Effect.andThen(
        Effect.sleep(options.askPostTakes ?? 0),
        Effect.sync(() => {
          if (options.askPostUnanswered === true) return LOST_CALL;
          asks.set(request.id, { ...request });
          asksVersion += 1;

          return STANDS;
        }),
      ),
    lapseAsk: (id) =>
      Effect.sync(() => {
        const ask = asks.get(id);
        const answer = ask === undefined ? undefined : standingOf(ask);

        if (ask !== undefined && answer === undefined) {
          ask.lapsed = true;
          asksVersion += 1;
        }

        return answer === undefined ? {} : { answer };
      }),
    closeAsk: (id) =>
      Effect.sync(() => {
        asks.delete(id);
        asksVersion += 1;

        return { closed: true } as const;
      }),
    answerAsk: ({ id, decision, note }) =>
      Effect.sync(
        () => answerAsk(id, decision, note) ?? { failure: MACHINE_COMMAND_CALL_FAILURE.NOT_FOUND },
      ),
    postRecording: (id, mp4) =>
      Effect.sync(() => {
        if (options.recordingUnsent === true)
          return { failure: MACHINE_COMMAND_CALL_FAILURE.UNANSWERED };
        // A video posted after its result is one no call reads, so it is held to come first.
        assert.equal(settledResults.has(id), false, "the video goes up before the result");
        postedRecordings.set(id, mp4);

        return { kept: true } as const;
      }),
  };

  return {
    client,
    reads,
    claims,
    beats,
    named,
    joins,
    savedSettings,
    postedLooks,
    settledResults,
    postedRecordings,
    /** The asks the service holds, by their id. */
    asks,
    /** An ask answered on another of the account's devices, as the service takes it: the first answer stands. */
    answerElsewhere: (id: string, decision: MachineAskDecision, note?: string) =>
      Effect.sync(() => answerAsk(id, decision, note)),
    /** The device's settings changed on another device or the web, as Settings › Machines changes them. */
    changeElsewhere: (deviceId: string, settings: MachineDeviceSettings) =>
      Effect.sync(() => keep(deviceId, settings)),
    /** A command queued for the account, as an agent's call queues it. */
    queue: (command: MachineCommand, queuedAt: number) => {
      waiting.push({ ...command, queuedAt });
      version += 1;
    },
  };
}

const machine = (spawner: ReturnType<typeof scriptedSpawner>, reported: string[]) =>
  Layer.mergeAll(
    Layer.succeed(
      Environment,
      ConfigProvider.fromEnvRecord({ HOME: "/Users/developer", SHELL: "/bin/bash" }),
    ),
    reporterLayer((line) => {
      reported.push(line);
    }),
    spawner.layer,
    noNetwork,
  );

/** The gate as a test holds it: the setting, whether an account is signed in, and which. */
interface Gate {
  mode: MachineCommandMode;
  signedIn: boolean;
  account?: string;
  /** Whether the prompt's Allow all commands fails to keep the setting, as a file that cannot be written does. */
  saveFails?: boolean;
  /** The computer-use helper this Mac ships, its switch, whether the account has Computer use on (on unless said), and the apps allowed without asking; none ships no helper. */
  computer?: {
    helper: ComputerUseHelperSeam;
    enabled: boolean;
    offered?: boolean;
    allowed: string[];
  };
  /** The device this Mac joins as, and the apps Settings allows without asking; none claims as the account alone. */
  device?: { id: string; apps: string[]; applyFails?: number };
  /** What finishes as an agent's turn ends, as the task list would say; none watches no turn. */
  turnEnded?: (agentId: string) => Effect.Effect<void>;
  /** An agent's name as the task list would hold it; none names no agent. */
  agentName?: (agentId: string) => string | undefined;
}

/**
 * The concern composed over the scripted service, the gate as `gate` holds
 * it, with the asks it tells, as the panel would hear them, the modes the
 * prompt's Allow all commands wrote, one ask answered as the panel answers it,
 * and `moved`, which tells it the gate changed, as a setting written or an
 * account switched does.
 */
const subject = (
  service: ReturnType<typeof scriptedService>,
  spawner: ReturnType<typeof scriptedSpawner>,
  gate: Gate,
) => {
  type ToldAsk =
    | { readonly id: string; readonly command: string }
    | { readonly id: string; readonly app: string };

  const told: ToldAsk[][] = [];
  const written: MachineCommandMode[] = [];
  const reported: string[] = [];
  const devices: (string | undefined)[] = [];

  const emit = (kind: GatewayEventKind, payload: WireValue) => {
    if (kind === GATEWAY_EVENT.MACHINE_COMMAND_DEVICE_CHANGED && isRecord(payload)) {
      devices.push(Predicate.isString(payload.deviceId) ? payload.deviceId : undefined);
    }

    if (kind !== GATEWAY_EVENT.MACHINE_COMMAND_ASKS_CHANGED || !isRecord(payload)) return;
    const asks = Array.isArray(payload.asks) ? payload.asks : [];
    told.push(
      asks.flatMap((ask): ToldAsk[] => {
        if (!isRecord(ask) || !Predicate.isString(ask.id)) return [];

        if (Predicate.isString(ask.command)) return [{ id: ask.id, command: ask.command }];

        return isRecord(ask.app) && Predicate.isString(ask.app.name)
          ? [{ id: ask.id, app: ask.app.name }]
          : [];
      }),
    );
  };

  return Effect.gen(function* () {
    const moves = yield* PubSub.unbounded<void>();

    const dependencies: MachineCommandsDependencies = {
      kernel: { runMode: { sendsNetwork: true }, now: () => NOW, emit },
      account: { capabilitiesActive: () => gate.signedIn },
      accountId: () => gate.account ?? ACCOUNT,
      mode: Effect.sync(() => gate.mode),
      changed: Effect.map(PubSub.subscribe(moves), Stream.fromSubscription),
      allowAlways: Effect.sync(() => {
        if (gate.saveFails === true) return false;
        written.push(MACHINE_COMMAND_MODE.ALWAYS);
        gate.mode = MACHINE_COMMAND_MODE.ALWAYS;

        return true;
      }),
      client: service.client,
    };

    if (gate.turnEnded !== undefined) dependencies.turnEnded = gate.turnEnded;

    if (gate.agentName !== undefined) dependencies.agentName = gate.agentName;

    if (gate.computer !== undefined) {
      dependencies.computer = {
        helper: gate.computer.helper,
        enabled: Effect.sync(() => gate.computer?.enabled === true),
        offered: Effect.sync(() => gate.computer?.offered !== false),
        allowedApps: Effect.sync(() => [...(gate.computer?.allowed ?? [])]),
        allowApp: (app: string) =>
          Effect.sync(() => {
            gate.computer?.allowed.push(app);

            return true;
          }),
      };
    }

    if (gate.device !== undefined) {
      dependencies.device = {
        idFor: () => Effect.sync(() => gate.device?.id ?? ""),
        renewFor: () => Effect.die("no join is refused here"),
        machine: Effect.succeed({
          name: "Studio",
          platform: DEVICE_PLATFORM.DARWIN,
          arch: DEVICE_ARCH.ARM64,
        }),
        settings: Effect.sync(() => ({
          commandMode: gate.mode,
          alwaysAllowedApps: [...(gate.device?.apps ?? [])],
        })),
        applySettings: (settings: MachineDeviceSettings) =>
          Effect.sync(() => {
            // A write Settings refuses, as a file that cannot be written refuses it, changes nothing here.
            if ((gate.device?.applyFails ?? 0) > 0) {
              if (gate.device !== undefined)
                gate.device.applyFails = (gate.device.applyFails ?? 0) - 1;

              return false;
            }

            if (gate.device !== undefined) gate.device.apps = [...settings.alwaysAllowedApps];
            gate.mode = settings.commandMode;

            return true;
          }),
      };
    }

    const composer = yield* composeMachineCommands(dependencies).pipe(
      Effect.provide(machine(spawner, reported)),
    );

    return {
      composer,
      told,
      written,
      reported,
      /** The devices told to the windows as the one the Mac claims as, in order. */
      devices,
      moved: Effect.asVoid(PubSub.publish(moves, undefined)),
      /** The asks waiting as last told. */
      asks: () => told.at(-1) ?? [],
      answer: (id: string, decision: MachineCommandDecision, note?: string) =>
        composer.acts.MACHINE_COMMAND_ANSWER(
          note === undefined ? { id, decision } : { id, decision, note },
        ),
    };
  });
};

it.effect("with the setting on Never, or no account signed in, the service is never read", () =>
  Effect.gen(function* () {
    for (const gate of [
      { mode: MACHINE_COMMAND_MODE.NEVER, signedIn: true },
      { mode: MACHINE_COMMAND_MODE.ALWAYS, signedIn: false },
    ]) {
      const spawner = scriptedSpawner(() => ({ exitCode: 0 }));
      const service = scriptedService();
      service.queue(COMMAND, NOW);
      const { composer } = yield* subject(service, spawner, gate);

      yield* Effect.scoped(Effect.andThen(composer.lifetime, TestClock.adjust("1 minute")));

      assert.deepEqual(service.reads, [], JSON.stringify(gate));
      assert.deepEqual(service.beats, [], JSON.stringify(gate));
      assert.deepEqual(spawner.spawned, []);
    }
  }),
);

it.effect(
  "an account switched ends the follow and stops the commands it ran, and the next names the new account",
  () =>
    Effect.gen(function* () {
      const spawner = scriptedSpawner(() => ({ exitCode: 0, after: "1 minute" }));
      const service = scriptedService();
      service.queue(COMMAND, NOW);
      const gate: Gate = { mode: MACHINE_COMMAND_MODE.ALWAYS, signedIn: true, account: ACCOUNT };
      const { composer, moved } = yield* subject(service, spawner, gate);

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* composer.lifetime;
          yield* settled;
          assert.equal(spawner.spawned[0]?.ended, "running");
          gate.account = "user-other";
          yield* moved;
          yield* settled;
          assert.notEqual(spawner.spawned[0]?.ended, "running", "the first account's command");
        }),
      );

      assert.equal(service.reads[0]?.userId, ACCOUNT);
      assert.ok(service.reads.some((read) => read.userId === "user-other"));
    }),
);

/** The ask a claimed command is told as, under Ask every time, once the follow has claimed it. */
const askedFor = (
  service: ReturnType<typeof scriptedService>,
  spawner: ReturnType<typeof scriptedSpawner>,
  commands: readonly MachineCommand[],
  gate: Gate = { mode: MACHINE_COMMAND_MODE.ASK, signedIn: true },
) =>
  Effect.gen(function* () {
    for (const command of commands) service.queue(command, NOW);
    const built = yield* subject(service, spawner, gate);
    yield* built.composer.lifetime;
    yield* settled;

    return built;
  });

it.effect(
  "under Ask every time, a claimed command is told as an ask and runs only once the developer allows it once",
  () =>
    Effect.gen(function* () {
      const spawner = scriptedSpawner(() => ({ stdout: "v24.0.0\n", exitCode: 0 }));
      const service = scriptedService();
      yield* Effect.scoped(
        Effect.gen(function* () {
          const built = yield* askedFor(service, spawner, [COMMAND]);
          assert.deepEqual(built.asks(), [{ id: COMMAND.id, command: COMMAND.command }]);
          assert.deepEqual(spawner.spawned, [], "nothing runs before the answer");
          yield* TestClock.adjust("30 seconds");
          yield* settled;
          assert.deepEqual(spawner.spawned, [], "nor while the ask waits inside the timeout");

          yield* built.answer(COMMAND.id, MACHINE_COMMAND_DECISION.ALLOW_ONCE);
          yield* settled;
          assert.deepEqual(built.asks(), [], "the ask goes as it is answered");
          assert.deepEqual(built.written, [], "allowing once writes no setting");
          assert.equal(spawner.spawned.length, 1);
          assert.deepEqual(service.settledResults.get(COMMAND.id), {
            exitCode: 0,
            stdout: "v24.0.0\n",
            stderr: "",
            truncated: false,
            timedOut: false,
          });
        }),
      );
    }),
);

it.effect(
  "Deny answers the call as not run, declined, with the words given, and runs nothing",
  () =>
    Effect.gen(function* () {
      const spawner = scriptedSpawner(() => ({ exitCode: 0 }));
      const service = scriptedService();
      yield* Effect.scoped(
        Effect.gen(function* () {
          const built = yield* askedFor(service, spawner, [COMMAND]);
          yield* built.answer(
            COMMAND.id,
            MACHINE_COMMAND_DECISION.DENY,
            "Use the staging database",
          );
          yield* settled;
          assert.deepEqual(built.asks(), []);
          // An answer after the ask went runs nothing (below).
          yield* built.answer(COMMAND.id, MACHINE_COMMAND_DECISION.ALLOW_ONCE);
          yield* settled;
        }),
      );
      const answered = service.settledResults.get(COMMAND.id);
      assert.ok(answered !== undefined && "refused" in answered, "the call hears it was not run");
      assert.match(answered.refused, /declined.*Use the staging database/u);
      assert.equal(answered.outcome, MACHINE_REFUSAL.DECLINED);
      assert.deepEqual(spawner.spawned, []);
    }),
);

it.effect(
  "an ask of an account that signed out is withdrawn, its call told at once that no one answered, and an answer after the switch runs nothing",
  () =>
    Effect.gen(function* () {
      const spawner = scriptedSpawner(() => ({ exitCode: 0 }));
      const service = scriptedService();
      const gate: Gate = { mode: MACHINE_COMMAND_MODE.ASK, signedIn: true, account: ACCOUNT };
      yield* Effect.scoped(
        Effect.gen(function* () {
          const built = yield* askedFor(service, spawner, [COMMAND], gate);
          assert.equal(built.asks().length, 1);
          gate.account = "user-other";
          // The change ends the follow, and the next turn lets the ask go.
          yield* built.moved;
          yield* settled;
          assert.deepEqual(built.asks(), []);
          yield* built.answer(COMMAND.id, MACHINE_COMMAND_DECISION.ALLOW_ONCE);
          yield* settled;
        }),
      );
      assert.deepEqual(spawner.spawned, []);
      const answered = service.settledResults.get(COMMAND.id);
      assert.ok(answered !== undefined && "refused" in answered, "the call hears at once");
      assert.equal(answered.outcome, MACHINE_REFUSAL.UNANSWERED);
    }),
);

it.effect(
  "an app agents are never offered, or any app with the switch off, is answered not run without asking, and the helper acts on nothing",
  () =>
    Effect.gen(function* () {
      for (const enabled of [true, false]) {
        const scripted = scriptedHelper([TERMINAL]);
        const service = scriptedService();
        const command = computerCommand(COMMAND.id, AGENT, "Terminal");
        service.queue(command, NOW);

        const { composer, told } = yield* subject(
          service,
          scriptedSpawner(() => ({ exitCode: 0 })),
          {
            mode: MACHINE_COMMAND_MODE.ALWAYS,
            signedIn: true,
            computer: { helper: scripted.helper, enabled, allowed: [] },
          },
        );

        yield* Effect.scoped(Effect.andThen(composer.lifetime, settled));

        const result = service.settledResults.get(command.id);
        assert.ok(result !== undefined && "refused" in result, `enabled: ${String(enabled)}`);
        assert.deepEqual(told, [], "nothing was asked");
        assert.ok(
          scripted.asked.every((request) => NO_ACTION.includes(request.op)),
          "no action reached the helper",
        );
      }
    }),
);
