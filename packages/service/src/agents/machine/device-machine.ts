import { randomUUID } from "node:crypto";
import { CHECKOUT_DIFF_EXIT } from "@repo/agent-runner/checkout-diff";
import type { DatabaseServices } from "@repo/database/core/query";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import {
  type DeviceAgentPin,
  deviceAgentLineQueuedAfter,
  deviceAgentLineStanding,
  deviceAgentOfSession,
  deviceAgentPin,
  deviceAgentRequestAnswer,
  latestDeviceAgentLaunch,
  queueDeviceAgentLine,
  queueDeviceAgentRequest,
  withdrawDeviceAgentRequest,
  withdrawUnclaimedDeviceAgentLine,
} from "@repo/database/models/device-agent-store";
import { deviceLayout, devicesNamed, devicesSeenSince } from "@repo/database/models/device-store";
import { hostRemoved } from "@repo/database/models/host-store";
import { sealMacLaunchSecrets } from "@repo/database/models/provider-key-seal";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { AGENT_MACHINE, MAC_PRESENCE } from "@repo/features/agent-wire";
import { CHECKOUT_RESTORE_EXIT } from "@repo/features/checkout-restore";
import {
  DEVICE_AGENT_BOUNDS,
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_CAPABILITY,
  type DeviceAgentAnswer,
  type DeviceAgentLaunchPayload,
  type DeviceAgentLineKind,
  type DeviceAgentObject,
  type DeviceAgentRequestKind,
  type DeviceCapability,
  deviceAgentFilesPayloadSchema,
  deviceAgentLaunchPayloadSchema,
  deviceAgentLaunchSecretsSchema,
  deviceAgentLayoutIn,
  deviceAgentRestorePayloadSchema,
  deviceAgentsFolder,
} from "@repo/features/device-agent-wire";
import {
  COMMAND_GONE,
  type CommandExit,
  type SandboxError,
  type SandboxFile,
  SandboxGone,
  SandboxUnavailable,
} from "@repo/sandbox";
import {
  Brand,
  Clock,
  type Context,
  Duration,
  Effect,
  Exit,
  Option,
  Redacted,
  Schema,
} from "effect";
import { HostedEnvironment } from "../../environment.js";
import { heldUntil } from "../../http/held-read.js";
import { SANDBOX_UPLOAD_SECONDS } from "../../storage/attachment-uploads.js";
import { keyRingOf } from "../coder-host/agent-runtime-choice.js";
import { type CheckoutServices, launchCheckoutRead } from "../coder-host/checkout.js";
import {
  type AgentMachineService,
  ATTACHMENT_FILE_MODE,
  CHECKOUT_DIFF_OUTCOME,
  type CheckoutDiffOutcome,
  type FoundPlace,
  LaunchRefused,
  type MachineKept,
  type MachineLayout,
  type MachineName,
  type MachineOpen,
  type MachinePlace,
  type MachineRunning,
  type OpenedPlace,
  RESTORE_OUTCOME,
  RUNNER_RECORD,
  type RunnerHandle,
  type RunnerLaunch,
  type SelfUpload,
} from "./agent-machine.js";
import type { SandboxUpload } from "./sandbox-upload.js";
import { fetchesMissed, fileFetches } from "./stored-file-fetch.js";

const MAC_MACHINE = {
  ANSWER_WAIT: Duration.seconds(30),
  POLL: Duration.millis(250),
  EXIT_WAIT: Duration.seconds(2),
  RESTORE_WAIT: Duration.millis(
    DEVICE_AGENT_BOUNDS.RESTORE_MS + DEVICE_AGENT_BOUNDS.RESTORE_CLAIM_MS,
  ),
  DIFF_WAIT: Duration.millis(DEVICE_AGENT_BOUNDS.DIFF_WAIT_MS),
  UPLOAD_WAIT: Duration.seconds(SANDBOX_UPLOAD_SECONDS + 10),
  FETCH_WAIT: Duration.millis(DEVICE_AGENT_BOUNDS.FETCH_WAIT_MS + 10_000),
} as const;

export interface DeviceMachineService extends AgentMachineService {
  readonly owns: (session: string) => Effect.Effect<boolean, SandboxError>;
  readonly open: <A, E, R, B, EB, RB>(
    ask: MachineOpen<B, EB, RB>,
    use: (opened: OpenedPlace, beside: B) => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | EB | LaunchRefused | { readonly _tag: string }, R | RB>;
  readonly launchRunner: <A, E, R, EL, RL, ES = never, RS = never>(
    place: MachinePlace,
    launch: RunnerLaunch<A, E, R, EL, RL, ES, RS>,
  ) => Effect.Effect<
    { readonly handle: RunnerHandle; readonly ready: A },
    E | EL | ES | SandboxError | { readonly _tag: string },
    R | RL | RS | CheckoutServices
  >;
}

const runningOfAgent = Brand.nominal<MachineRunning>();
const nameOfAgent = Brand.nominal<MachineName>();

const encodeFilesPayload = Schema.encodeSync(deviceAgentFilesPayloadSchema);
const encodeLaunchPayload = Schema.encodeSync(deviceAgentLaunchPayloadSchema);
const encodeRestorePayload = Schema.encodeSync(deviceAgentRestorePayloadSchema);
const encodeSecrets = Schema.encodeSync(Schema.fromJsonString(deviceAgentLaunchSecretsSchema));

function macFolders(
  device: {
    readonly home: string;
    readonly agentsFolder: string | null;
    readonly tempFolder: string;
    readonly attachmentsFolder: string;
  },
  agentId: string,
) {
  return deviceAgentLayoutIn(
    {
      agentsFolder: device.agentsFolder ?? deviceAgentsFolder(device.home),
      tempFolder: device.tempFolder,
      attachmentsFolder: device.attachmentsFolder,
    },
    agentId,
  );
}

export const macCheckoutsOf = (userId: string, deviceId: string) =>
  Effect.map(
    deviceLayout(userId, deviceId),
    Option.map((device) => ({
      checkoutPathOf: (agentId: string) => macFolders(device, agentId).checkoutPath,
    })),
  );

function macPlace(session: string, agentId: string): MachinePlace {
  return {
    machine: AGENT_MACHINE.DEVICE,
    session,
    name: nameOfAgent(agentId),
    running: runningOfAgent(agentId),
  };
}

function stdinLine(text: string) {
  return { kind: DEVICE_AGENT_LINE_KIND.MESSAGE, payload: { text } } as const;
}

function unavailable(): SandboxUnavailable {
  return new SandboxUnavailable({});
}

function deviceTopics(userId: string): readonly SyncTopic[] {
  return [[TOPIC.ACCOUNT, userId]];
}

function filesLines(files: readonly SandboxFile[]): readonly (readonly SandboxFile[])[] {
  const lines: SandboxFile[][] = [];
  let bytes = 0;

  for (const file of files) {
    const size = Buffer.byteLength(file.path) + file.contents.byteLength;
    const line = lines.at(-1);

    if (line === undefined || bytes + size > DEVICE_AGENT_BOUNDS.MAX_FILES_LINE_BYTES) {
      lines.push([file]);
      bytes = size;
    } else {
      line.push(file);
      bytes += size;
    }
  }

  return lines;
}

function deviceMachineOver(
  context: Context.Context<DatabaseServices>,
  environment: Option.Option<typeof HostedEnvironment.Service>,
): DeviceMachineService {
  const stored = <A, E>(effect: Effect.Effect<A, E, DatabaseServices>) =>
    effect.pipe(
      Effect.provideContext(context),
      Effect.mapError(() => unavailable()),
    );

  const pinOfPlace = (place: MachinePlace) =>
    Effect.flatMap(stored(deviceAgentPin(place.running)), (pin) =>
      Option.isSome(pin) ? Effect.succeed(pin.value) : Effect.fail(unavailable()),
    );

  const pinOfSession = (session: string) => stored(deviceAgentOfSession(session));

  const layoutOf = (userId: string, agentId: string, deviceId: string | null | undefined) =>
    Effect.gen(function* () {
      if (deviceId === null || deviceId === undefined) {
        return yield* new LaunchRefused({ reason: "no mac" });
      }

      const device = yield* stored(deviceLayout(userId, deviceId));

      if (Option.isNone(device)) {
        if (yield* stored(hostRemoved(userId, deviceId))) {
          return yield* new LaunchRefused({ reason: "host removed", deviceRemoved: true });
        }

        const named = (yield* stored(devicesNamed([deviceId]))).get(deviceId);

        return yield* named?.userId === userId
          ? new LaunchRefused({ reason: "host unregistered", deviceAway: true })
          : new LaunchRefused({ reason: "no mac" });
      }

      const folders = macFolders(device.value, agentId);

      const layout: MachineLayout = {
        checkoutPath: folders.checkoutPath,
        installedSkills: undefined,
        skillsUpload: undefined,
        attachments: folders.attachments,
        sharedFiles: folders.sharedFiles,
        claudeExecutable: device.value.claudeExecutable,
        codexExecutable: device.value.codexExecutable ?? undefined,
        cursorSdk: device.value.cursorSdk ?? undefined,
        agyExecutable: device.value.agyExecutable ?? undefined,
        codexHome: undefined,
        linesRead: false,
        diskSessions: true,
        permissionModes: device.value.capabilities.includes(DEVICE_CAPABILITY.PERMISSION_MODES),
        fetchesFiles: device.value.capabilities.includes(DEVICE_CAPABILITY.FETCH_FILE),
      };

      return layout;
    });

  const queued = (
    pin: DeviceAgentPin,
    line: {
      readonly id?: string;
      readonly kind: DeviceAgentLineKind;
      readonly payload: DeviceAgentObject;
      readonly sealedSecrets?: string;
    },
  ) =>
    Effect.flatMap(
      stored(queueDeviceAgentLine(pin.userId, { agentId: pin.agentId, ...line })),
      (row) => (Option.isSome(row) ? Effect.void : Effect.fail(unavailable())),
    );

  const runnerEnded = (pin: DeviceAgentPin, handle: RunnerHandle) =>
    Effect.map(
      stored(deviceAgentLineStanding(pin.userId, handle.command)),
      (standing) => Option.isNone(standing) || standing.value.settled,
    );

  const present = (pin: DeviceAgentPin) =>
    Effect.gen(function* () {
      if (pin.deviceId === null) return false;
      const now = yield* Clock.currentTimeMillis;
      const since = new Date(now - MAC_PRESENCE.FRESH_MS);
      const seen = yield* stored(devicesSeenSince(pin.userId, since));

      return seen.some((device) => device.id === pin.deviceId);
    });

  const refuseAway = (pin: DeviceAgentPin) =>
    Effect.gen(function* () {
      if (yield* present(pin)) return;

      if (pin.deviceId !== null && (yield* stored(hostRemoved(pin.userId, pin.deviceId)))) {
        return yield* new LaunchRefused({ reason: "host removed", deviceRemoved: true });
      }

      return yield* new LaunchRefused({ reason: "mac away", deviceAway: true });
    });

  const asked = (
    session: string,
    kind: DeviceAgentRequestKind,
    args: DeviceAgentObject,
    wait: Duration.Duration = MAC_MACHINE.ANSWER_WAIT,
  ) =>
    Effect.gen(function* () {
      const pin = yield* pinOfSession(session);

      if (Option.isNone(pin) || !(yield* present(pin.value))) return yield* unavailable();
      const { userId, agentId } = pin.value;
      const id = randomUUID();

      const answer = yield* Effect.gen(function* () {
        if (!(yield* stored(queueDeviceAgentRequest(userId, { id, agentId, kind, args })))) {
          return Option.none<DeviceAgentAnswer>();
        }

        const held = yield* heldUntil(
          stored(deviceAgentRequestAnswer(userId, id)),
          Option.isSome,
          deviceTopics(userId),
          MAC_MACHINE.POLL,
          wait,
        );

        return Option.flatMap(held, ({ read }) => read);
      }).pipe(Effect.ensuring(Effect.ignore(stored(withdrawDeviceAgentRequest(userId, id)))));

      if (Option.isNone(answer) || answer.value.kind !== kind) return yield* unavailable();

      return answer.value;
    });

  const exitOfLine = (pin: DeviceAgentPin, lineId: string) =>
    Effect.map(stored(deviceAgentLineStanding(pin.userId, lineId)), (standing): CommandExit => {
      if (Option.isNone(standing)) return COMMAND_GONE;

      if (!standing.value.settled) return null;

      return standing.value.exitCode ?? COMMAND_GONE;
    });

  const exitOf = (pin: DeviceAgentPin, handle: RunnerHandle) => exitOfLine(pin, handle.command);

  const registered = (pin: DeviceAgentPin, capability: DeviceCapability) =>
    pin.deviceId === null
      ? Effect.succeed(false)
      : Effect.map(stored(deviceLayout(pin.userId, pin.deviceId)), (standing) =>
          Option.exists(standing, (device) => device.capabilities.includes(capability)),
        );

  const restoresCheckout = (pin: DeviceAgentPin) =>
    registered(pin, DEVICE_CAPABILITY.RESTORE_CHECKOUT);

  const signsInOwnGithub = (pin: DeviceAgentPin) =>
    registered(pin, DEVICE_CAPABILITY.GITHUB_SIGN_IN);

  const uploadOnMac = (session: string): SelfUpload => ({
    probe: (path, headBytes) =>
      Effect.map(
        asked(session, DEVICE_AGENT_REQUEST_KIND.PROBE_FILE, {
          path,
          headBytes: Math.min(headBytes, DEVICE_AGENT_BOUNDS.MAX_PROBE_HEAD_BYTES),
        }),
        (answer) =>
          answer.kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE && answer.size !== null
            ? { size: answer.size, head: answer.head }
            : undefined,
      ),
    upload: (path, upload: SandboxUpload) =>
      Effect.asVoid(
        asked(
          session,
          DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE,
          { path, url: upload.url, headers: { ...upload.headers } },
          MAC_MACHINE.UPLOAD_WAIT,
        ),
      ),
    uploadPhoneCopy: () => Effect.succeed(false),
    uploadBurnedVideo: () => Effect.succeed(false),
    uploadBurnedComparisonVideo: () => Effect.succeed(false),
  });

  const keyRing = keyRingOf(Option.getOrUndefined(environment)?.providerKeyEncryptionKeys);

  return {
    owns: (session) => Effect.map(pinOfSession(session), Option.isSome),

    layout: (agent) => layoutOf(agent.userId, agent.id, agent.deviceId),

    open: (ask, use) =>
      Effect.gen(function* () {
        const [layout, beside] = yield* Effect.all(
          [layoutOf(ask.agent.userId, ask.agent.id, ask.agent.deviceId), ask.beside],
          { concurrency: "unbounded" },
        );

        return yield* use(
          {
            place: macPlace(ask.session, ask.agent.id),
            name: nameOfAgent(ask.agent.id),
            checkoutPath: layout.checkoutPath,
            finishCheckout: Effect.void,
          },
          beside,
        );
      }),

    findPlace: (_userId, session) =>
      Effect.gen(function* () {
        const pin = yield* pinOfSession(session);

        if (Option.isNone(pin)) return Option.none<FoundPlace>();
        const { userId, agentId } = pin.value;
        const launch = yield* stored(latestDeviceAgentLaunch(userId, agentId));
        const place = macPlace(session, agentId);

        const payload = Option.flatMap(launch, (line) =>
          Option.getSuccess(
            Schema.decodeUnknownResult(deviceAgentLaunchPayloadSchema)(line.payload),
          ),
        );

        const mark = Option.map(payload, (read) => ({
          firstSequence: read.firstSequence,
          ...(read.fingerprint !== undefined && { fingerprint: read.fingerprint }),
        }));

        const live =
          Option.isSome(launch) &&
          Option.isSome(mark) &&
          !launch.value.settled &&
          !launch.value.stopped
            ? { handle: { ...place, command: launch.value.id }, mark: mark.value }
            : undefined;

        const found: FoundPlace = {
          machine: AGENT_MACHINE.DEVICE,
          session,
          agentId,
          name: nameOfAgent(agentId),
          running: place,
          runner: live,
          launch: Option.getOrUndefined(mark),
          // SAFETY: the pin is this machine's own to read back; no caller reads it.
          kept: pin.value as DeviceAgentPin & MachineKept,
        };

        return Option.some(found);
      }),

    recordRunner: (place, record) =>
      Effect.gen(function* () {
        if (record.kind === RUNNER_RECORD.RUNNING) return;
        const pin = yield* pinOfPlace(macPlace(place.session, place.agentId));
        const launch = yield* stored(latestDeviceAgentLaunch(pin.userId, pin.agentId));

        if (Option.isNone(launch) || launch.value.settled || launch.value.stopped) return;
        yield* queued(pin, { kind: DEVICE_AGENT_LINE_KIND.STOP, payload: {} });
      }),

    writeGitHubCredential: (_place, _credential, homeFiles = []) =>
      homeFiles.length === 0
        ? Effect.void
        : Effect.fail(new LaunchRefused({ reason: "no home files on a device" })),

    resume: (found) =>
      found.running === undefined
        ? Effect.fail(unavailable())
        : Effect.succeed({ place: found.running, created: false }),

    stop: () => Effect.void,

    discard: () => Effect.void,

    writeHomeFiles: () => Effect.fail(new LaunchRefused({ reason: "no home files on a device" })),

    writeFiles: (place, files: readonly SandboxFile[]) =>
      Effect.flatMap(pinOfPlace(place), (pin) =>
        Effect.andThen(
          refuseAway(pin),
          Effect.forEach(
            filesLines(files),
            (line) =>
              queued(pin, {
                kind: DEVICE_AGENT_LINE_KIND.FILES,
                payload: encodeFilesPayload({
                  files: line.map((file) => ({
                    path: file.path,
                    mode: file.mode,
                    contents: file.contents,
                  })),
                }),
              }),
            { discard: true },
          ),
        ),
      ),

    fetchFiles: (place, files) =>
      Effect.flatMap(fileFetches(files), (fetches) =>
        fetchesMissed(fetches, (fetch) =>
          Effect.map(
            asked(
              place.session,
              DEVICE_AGENT_REQUEST_KIND.FETCH_FILE,
              { path: fetch.path, url: fetch.url, mode: fetch.mode, byteCount: fetch.byteCount },
              MAC_MACHINE.FETCH_WAIT,
            ),
            (answer) => answer.kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE && answer.fetched,
          ),
        ),
      ),

    checkOutMissing: () => Effect.void,
    launchRunner: (place, launch) =>
      Effect.gen(function* () {
        const pin = yield* pinOfPlace(place);
        yield* refuseAway(pin);

        const read = Effect.gen(function* () {
          const agent = yield* stored(readAgent(pin.userId, pin.agentId));

          if (Option.isNone(agent) || !hasRepository(agent.value))
            return { agent, checkout: Exit.succeed(undefined) };
          const target = { userId: pin.userId, conversationId: agent.value.conversationId };
          const keepsIdentity = yield* registered(pin, DEVICE_CAPABILITY.KEEPS_IDENTITY);

          return {
            agent,
            checkout: yield* Effect.exit(launchCheckoutRead(target, agent.value, keepsIdentity)),
          };
        });

        const [, ready, { agent, checkout }, ring] = yield* Effect.all(
          [launch.started ?? Effect.void, launch.ready, read, keyRing],
          { concurrency: "unbounded" },
        );

        if (Option.isNone(agent)) return yield* new LaunchRefused({ reason: "no agent" });

        if (hasRepository(agent.value) && !(yield* signsInOwnGithub(pin))) {
          yield* Effect.ignore(launch.abandon(ready));

          return yield* new LaunchRefused({ reason: "host predates its own github sign-in" });
        }

        const id = randomUUID();
        const handle: RunnerHandle = { ...place, command: id };
        yield* Effect.gen(function* () {
          const reads = yield* checkout;
          const layout = yield* layoutOf(pin.userId, pin.agentId, pin.deviceId);
          const { mark } = launch;
          const lines = yield* launch.firstLines(ready, handle);

          const sealedSecrets = sealMacLaunchSecrets(
            ring,
            { userId: pin.userId, agentId: pin.agentId },
            Redacted.make(encodeSecrets({ env: launch.env, stdin: lines ?? "" })),
          );

          const payload: DeviceAgentLaunchPayload = {
            checkoutPath: layout.checkoutPath,
            repository: agent.value.repository,
            startBranch: agent.value.startBranch,
            firstSequence: mark.firstSequence,
            ...(mark.fingerprint !== undefined && { fingerprint: mark.fingerprint }),
            ...(reads !== undefined && {
              identity: reads.identity,
              defaultBranch: reads.defaultBranch,
            }),
          };

          yield* queued(pin, {
            id,
            kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
            payload: encodeLaunchPayload(payload),
            sealedSecrets,
          });
        }).pipe(Effect.tapError(() => Effect.ignore(launch.abandon(ready))));

        return { handle, ready };
      }),

    writeLine: (handle, text) =>
      Effect.gen(function* () {
        const pin = yield* pinOfPlace(handle);

        if (yield* runnerEnded(pin, handle)) {
          return yield* new SandboxGone({});
        }

        yield* refuseAway(pin);
        yield* queued(pin, stdinLine(text));
      }),

    wrote: (handle, text) =>
      Effect.flatMap(pinOfPlace(handle), (pin) =>
        stored(deviceAgentLineQueuedAfter(pin.userId, handle.command, stdinLine(text))),
      ),

    runnerExit: (handle, within = MAC_MACHINE.EXIT_WAIT) =>
      Effect.gen(function* () {
        const pin = yield* pinOfPlace(handle);

        const settled = yield* heldUntil(
          exitOf(pin, handle),
          (exit) => exit !== null,
          deviceTopics(pin.userId),
          MAC_MACHINE.POLL,
          within,
        );

        return Option.match(settled, { onNone: () => null, onSome: ({ read }) => read });
      }),

    kill: (handle) =>
      Effect.gen(function* () {
        const pin = yield* pinOfPlace(handle);

        if (yield* runnerEnded(pin, handle)) return;
        yield* queued(pin, { kind: DEVICE_AGENT_LINE_KIND.STOP, payload: {} });
      }),

    readFile: (session, path, bound) =>
      Effect.map(
        asked(session, DEVICE_AGENT_REQUEST_KIND.READ_FILE, {
          path,
          maxBytes: Math.min(bound, DEVICE_AGENT_BOUNDS.MAX_ANSWER_BYTES) + 1,
        }),
        (answer) =>
          answer.kind === DEVICE_AGENT_REQUEST_KIND.READ_FILE && answer.bytes !== null
            ? answer.bytes
            : undefined,
      ),

    checkoutPath: (session) =>
      Effect.gen(function* () {
        const pin = yield* pinOfSession(session);

        if (Option.isNone(pin)) return yield* unavailable();
        const { userId, agentId, deviceId } = pin.value;

        return (yield* layoutOf(userId, agentId, deviceId)).checkoutPath;
      }),

    writeFile: (session, file) =>
      Effect.gen(function* () {
        const pin = yield* pinOfSession(session);

        if (Option.isNone(pin)) return yield* unavailable();
        yield* refuseAway(pin.value);
        const { userId, agentId, deviceId } = pin.value;
        const layout = yield* layoutOf(userId, agentId, deviceId);
        const path = `${layout.attachments}/${file.name}`;
        const id = randomUUID();

        yield* queued(pin.value, {
          id,
          kind: DEVICE_AGENT_LINE_KIND.FILES,
          payload: encodeFilesPayload({
            files: [{ path, mode: ATTACHMENT_FILE_MODE, contents: file.contents }],
          }),
        });

        const settled = yield* heldUntil(
          exitOfLine(pin.value, id),
          (exit) => exit !== null,
          deviceTopics(userId),
          MAC_MACHINE.POLL,
          MAC_MACHINE.ANSWER_WAIT,
        ).pipe(
          Effect.ensuring(Effect.ignore(stored(withdrawUnclaimedDeviceAgentLine(userId, id)))),
        );

        if (Option.isNone(settled)) return yield* unavailable();
        const exit = settled.value.read;

        if (exit !== 0 && exit !== COMMAND_GONE) return yield* unavailable();

        return path;
      }),

    restoreCheckout: (session, snapshot) =>
      Effect.gen(function* () {
        const pin = yield* pinOfSession(session);

        if (Option.isNone(pin)) return RESTORE_OUTCOME.MISSING;
        yield* refuseAway(pin.value);

        if (!(yield* restoresCheckout(pin.value))) return RESTORE_OUTCOME.UNSUPPORTED;
        const id = randomUUID();
        yield* queued(pin.value, {
          id,
          kind: DEVICE_AGENT_LINE_KIND.RESTORE,
          payload: encodeRestorePayload(snapshot),
        });

        const settled = yield* heldUntil(
          exitOfLine(pin.value, id),
          (exit) => exit !== null,
          deviceTopics(pin.value.userId),
          MAC_MACHINE.POLL,
          MAC_MACHINE.RESTORE_WAIT,
        ).pipe(
          Effect.ensuring(
            Effect.ignore(stored(withdrawUnclaimedDeviceAgentLine(pin.value.userId, id))),
          ),
        );

        const exit = Option.match(settled, { onNone: () => null, onSome: ({ read }) => read });

        if (exit === 0) return RESTORE_OUTCOME.RESTORED;

        if (exit === CHECKOUT_RESTORE_EXIT.MISSING) return RESTORE_OUTCOME.MISSING;

        if (exit === COMMAND_GONE) return RESTORE_OUTCOME.UNSUPPORTED;

        return RESTORE_OUTCOME.FAILED;
      }),

    diffCheckout: (session, range) =>
      Effect.gen(function* () {
        const pin = yield* pinOfSession(session);
        const missing: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.MISSING };

        if (Option.isNone(pin)) return missing;
        yield* refuseAway(pin.value);

        if (!(yield* registered(pin.value, DEVICE_CAPABILITY.DIFF_CHECKOUT))) {
          const unsupported: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.UNSUPPORTED };

          return unsupported;
        }

        const answer = yield* asked(
          session,
          DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT,
          { from: range.from, to: range.to },
          MAC_MACHINE.DIFF_WAIT,
        );

        if (answer.kind !== DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT) return missing;

        if (answer.exit === 0) {
          const diffed: CheckoutDiffOutcome = {
            outcome: CHECKOUT_DIFF_OUTCOME.DIFFED,
            diff: answer.diff,
          };

          return diffed;
        }

        if (answer.exit === CHECKOUT_DIFF_EXIT.MISSING) return missing;
        const failed: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.FAILED };

        return failed;
      }),

    phoneVideo: () => Effect.succeed(undefined),
    phoneAudio: () => Effect.succeed(undefined),
    burnedVideo: () => Effect.succeed(undefined),
    renderRecordingGif: () => Effect.succeed(undefined),
    burnedComparisonVideo: () => Effect.succeed(undefined),
    renderComparisonGif: () => Effect.succeed(undefined),
    selfUpload: (session) =>
      Effect.gen(function* () {
        const pin = yield* pinOfSession(session);

        if (Option.isNone(pin) || !(yield* registered(pin.value, DEVICE_CAPABILITY.UPLOAD_FILE))) {
          return undefined;
        }

        return uploadOnMac(session);
      }),
  };
}

export const deviceMachine: Effect.Effect<DeviceMachineService, never, DatabaseServices> =
  Effect.gen(function* () {
    const context = yield* Effect.context<DatabaseServices>();
    const environment = yield* Effect.serviceOption(HostedEnvironment);

    return deviceMachineOver(context, environment);
  });
