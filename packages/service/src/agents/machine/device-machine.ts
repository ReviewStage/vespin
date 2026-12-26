import { randomUUID } from "node:crypto";
import { CHECKOUT_DIFF_EXIT, type CheckoutDiffRange } from "@repo/agent-runner/checkout-diff";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  AGENT_PLACE,
  type AgentMachinePlace,
  agentPlaceOf,
} from "@repo/database/models/agent-place";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import { type Agent, readAgent, worksAcrossWorkspace } from "@repo/database/models/agent-store";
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
import type { StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { AGENT_MACHINE, MAC_PRESENCE } from "@repo/features/agent-wire";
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
  deviceAgentRepositoryPath,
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
import { sameRepository } from "@repo/wire";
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
import { logWorkspaceReadFailure } from "../../github/github-refusal.js";
import { heldUntil } from "../../http/held-read.js";
import { SANDBOX_UPLOAD_SECONDS } from "../../storage/attachment-uploads.js";
import { keyRingOf } from "../coder-host/agent-runtime-choice.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import {
  CheckoutRefused,
  type CheckoutServices,
  launchCheckoutRead,
} from "../coder-host/checkout.js";
import { startsIn, workspaceRootOf } from "../repository-folder.js";
import { RUNTIME_REFUSAL } from "../sessions/agent-sessions.js";
import { connectedRepositories, workspaceFolderOf } from "../workspace-drive.js";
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
const encodeSecrets = Schema.encodeSync(Schema.fromJsonString(deviceAgentLaunchSecretsSchema));

type MacAgent = Pick<Agent, "id" | "cwd" | "repository">;

function macFolders(
  device: {
    readonly home: string;
    readonly agentsFolder: string | null;
    readonly tempFolder: string;
    readonly attachmentsFolder: string;
  },
  agent: MacAgent,
) {
  const layout = deviceAgentLayoutIn(
    {
      agentsFolder: device.agentsFolder ?? deviceAgentsFolder(device.home),
      tempFolder: device.tempFolder,
      attachmentsFolder: device.attachmentsFolder,
    },
    agent.id,
  );

  if (agent.cwd === null) return { ...layout, cwd: layout.checkoutPath };

  if (agent.repository === null) return { ...layout, cwd: agent.cwd, checkoutPath: agent.cwd };

  return {
    ...layout,
    cwd: agent.cwd,
    checkoutPath: deviceAgentRepositoryPath(layout.folder, agent.repository),
  };
}

const ownLayoutOf = (userId: string, deviceId: string) =>
  Effect.flatMap(memberDb(userId), (db) => deviceLayout(db, deviceId));

const ownRemoved = (userId: string, deviceId: string) =>
  Effect.flatMap(memberDb(userId), (db) => hostRemoved(db, deviceId));

export const macCheckoutsOf = (userId: string, deviceId: string) =>
  Effect.map(
    ownLayoutOf(userId, deviceId),
    Option.map((device) => ({
      cwdOf: (agent: MacAgent) => macFolders(device, agent).cwd,
      checkoutPathOf: (agent: MacAgent) => macFolders(device, agent).checkoutPath,
    })),
  );

export const macWorktreesFolder = (userId: string, deviceId: string, agentId: string) =>
  Effect.map(
    ownLayoutOf(userId, deviceId),
    Option.flatMap((device) =>
      device.capabilities.includes(DEVICE_CAPABILITY.REPOSITORY_WORKTREES)
        ? Option.some(macFolders(device, { id: agentId, cwd: null, repository: null }).folder)
        : Option.none(),
    ),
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

interface DeviceMachineContext {
  readonly database: Context.Context<DatabaseServices>;
  readonly keyRing: ReturnType<typeof keyRingOf>;
}

const stored = <A, E>(ctx: DeviceMachineContext, effect: Effect.Effect<A, E, DatabaseServices>) =>
  effect.pipe(
    Effect.provideContext(ctx.database),
    Effect.mapError(() => unavailable()),
  );

const pinOfPlace = (ctx: DeviceMachineContext, place: MachinePlace) =>
  Effect.flatMap(stored(ctx, deviceAgentPin(place.running)), (pin) =>
    Option.isSome(pin) ? Effect.succeed(pin.value) : Effect.fail(unavailable()),
  );

const pinOfSession = (ctx: DeviceMachineContext, session: string) =>
  stored(ctx, deviceAgentOfSession(session));

const pinnedPlaceOf = (pin: DeviceAgentPin) =>
  agentPlaceOf({ machine: AGENT_MACHINE.DEVICE, deviceId: pin.deviceId });

const machineRemoved = () =>
  new LaunchRefused({
    reason: "host removed",
    runtimeRefusal: RUNTIME_REFUSAL.DEVICE_REMOVED,
  });

const layoutOf = (
  ctx: DeviceMachineContext,
  userId: string,
  agent: MacAgent,
  place: AgentMachinePlace,
) =>
  Effect.gen(function* () {
    if (place.kind === AGENT_PLACE.CLOUD) return yield* new LaunchRefused({ reason: "no mac" });

    if (place.kind === AGENT_PLACE.DEVICE_REMOVED) return yield* machineRemoved();

    const { deviceId } = place;
    const device = yield* stored(ctx, ownLayoutOf(userId, deviceId));

    if (Option.isNone(device)) {
      if (yield* stored(ctx, ownRemoved(userId, deviceId))) {
        return yield* machineRemoved();
      }

      const named = (yield* stored(ctx, devicesNamed([deviceId]))).get(deviceId);

      return yield* named?.userId === userId
        ? new LaunchRefused({
            reason: "host unregistered",
            runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY,
          })
        : new LaunchRefused({ reason: "no mac" });
    }

    const folders = macFolders(device.value, agent);

    const layout: MachineLayout = {
      cwd: folders.cwd,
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
      fileImages: device.value.capabilities.includes(DEVICE_CAPABILITY.FILE_IMAGES),
    };

    return layout;
  });

const layoutOfPin = (ctx: DeviceMachineContext, pin: DeviceAgentPin) =>
  layoutOf(ctx, pin.userId, { ...pin, id: pin.agentId }, pinnedPlaceOf(pin));

const launchedRepository = (agent: Agent) =>
  Effect.gen(function* () {
    if (agent.repository !== null) return agent.repository;

    if (!worksAcrossWorkspace(agent) || agent.cwd === null) return undefined;
    const { cwd, userId, organizationId: workspaceId } = agent;

    const connected = yield* connectedRepositories({ workspaceId, userId }).pipe(
      Effect.tapError(logWorkspaceReadFailure),
      Effect.mapError(() => new CheckoutRefused({ reason: CODER_REFUSAL.GITHUB_UNAVAILABLE })),
    );

    const names = connected.map(({ fullName }) => workspaceFolderOf(fullName)).toSorted();
    const first = names.find((name) => startsIn(cwd, name)) ?? names[0];

    return connected.find(({ fullName }) => workspaceFolderOf(fullName) === first)?.fullName;
  });

const launchedBranch = (agent: Agent, launched: string) =>
  agent.repository !== null
    ? Effect.succeed(agent.startBranch)
    : Effect.map(
        readAgentRepositories(agent.userId, agent.id),
        (recorded) =>
          recorded.find((each) => sameRepository(each.repository, launched))?.baseBranch ?? null,
      );

const besideRepositories = (agent: Agent, launched: string) =>
  Effect.gen(function* () {
    const { userId, organizationId: workspaceId } = agent;

    const [connected, chosen] = yield* Effect.all(
      [connectedRepositories({ workspaceId, userId }), readAgentRepositories(userId, agent.id)],
      { concurrency: "unbounded" },
    );

    return connected
      .filter(({ fullName }) => !sameRepository(fullName, launched))
      .map(({ fullName }) => ({
        repository: fullName,
        branch:
          chosen.find((each) => sameRepository(each.repository, fullName))?.baseBranch ?? null,
      }));
  }).pipe(
    Effect.tapError(logWorkspaceReadFailure),
    Effect.orElseSucceed(() => []),
  );

const queued = (
  ctx: DeviceMachineContext,
  pin: DeviceAgentPin,
  line: {
    readonly id?: string;
    readonly kind: DeviceAgentLineKind;
    readonly payload: DeviceAgentObject;
    readonly sealedSecrets?: string;
  },
) =>
  Effect.flatMap(
    stored(ctx, queueDeviceAgentLine(pin.userId, { agentId: pin.agentId, ...line })),
    (row) => (Option.isSome(row) ? Effect.void : Effect.fail(unavailable())),
  );

const runnerEnded = (ctx: DeviceMachineContext, pin: DeviceAgentPin, handle: RunnerHandle) =>
  Effect.map(
    stored(ctx, deviceAgentLineStanding(pin.userId, handle.command)),
    (standing) => Option.isNone(standing) || standing.value.settled,
  );

const present = (ctx: DeviceMachineContext, pin: DeviceAgentPin) =>
  Effect.gen(function* () {
    const place = pinnedPlaceOf(pin);

    if (place.kind !== AGENT_PLACE.DEVICE) return false;
    const now = yield* Clock.currentTimeMillis;
    const since = new Date(now - MAC_PRESENCE.FRESH_MS);

    const seen = yield* stored(
      ctx,
      Effect.flatMap(memberDb(pin.userId), (db) => devicesSeenSince(db, since)),
    );

    return seen.some((device) => device.id === place.deviceId);
  });

const refuseAway = (ctx: DeviceMachineContext, pin: DeviceAgentPin) =>
  Effect.gen(function* () {
    if (yield* present(ctx, pin)) return;

    const place = pinnedPlaceOf(pin);

    if (
      place.kind !== AGENT_PLACE.DEVICE ||
      (yield* stored(ctx, ownRemoved(pin.userId, place.deviceId)))
    ) {
      return yield* machineRemoved();
    }

    return yield* new LaunchRefused({
      reason: "mac away",
      runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY,
    });
  });

const asked = (
  ctx: DeviceMachineContext,
  session: string,
  kind: DeviceAgentRequestKind,
  args: DeviceAgentObject,
  wait: Duration.Duration = MAC_MACHINE.ANSWER_WAIT,
) =>
  Effect.gen(function* () {
    const pin = yield* pinOfSession(ctx, session);

    if (Option.isNone(pin) || !(yield* present(ctx, pin.value))) return yield* unavailable();
    const { userId, agentId } = pin.value;
    const id = randomUUID();

    const answer = yield* Effect.gen(function* () {
      if (!(yield* stored(ctx, queueDeviceAgentRequest(userId, { id, agentId, kind, args })))) {
        return Option.none<DeviceAgentAnswer>();
      }

      const held = yield* heldUntil(
        stored(ctx, deviceAgentRequestAnswer(userId, id)),
        Option.isSome,
        deviceTopics(userId),
        MAC_MACHINE.POLL,
        wait,
      );

      return Option.flatMap(held, ({ read }) => read);
    }).pipe(Effect.ensuring(Effect.ignore(stored(ctx, withdrawDeviceAgentRequest(userId, id)))));

    if (Option.isNone(answer) || answer.value.kind !== kind) return yield* unavailable();

    return answer.value;
  });

const exitOfLine = (ctx: DeviceMachineContext, pin: DeviceAgentPin, lineId: string) =>
  Effect.map(stored(ctx, deviceAgentLineStanding(pin.userId, lineId)), (standing): CommandExit => {
    if (Option.isNone(standing)) return COMMAND_GONE;

    if (!standing.value.settled) return null;

    return standing.value.exitCode ?? COMMAND_GONE;
  });

const exitOf = (ctx: DeviceMachineContext, pin: DeviceAgentPin, handle: RunnerHandle) =>
  exitOfLine(ctx, pin, handle.command);

const registered = (
  ctx: DeviceMachineContext,
  pin: DeviceAgentPin,
  capability: DeviceCapability,
) => {
  const place = pinnedPlaceOf(pin);

  if (place.kind !== AGENT_PLACE.DEVICE) return Effect.succeed(false);

  return Effect.map(stored(ctx, ownLayoutOf(pin.userId, place.deviceId)), (standing) =>
    Option.exists(standing, (device) => device.capabilities.includes(capability)),
  );
};

const signsInOwnGithub = (ctx: DeviceMachineContext, pin: DeviceAgentPin) =>
  registered(ctx, pin, DEVICE_CAPABILITY.GITHUB_SIGN_IN);

const uploadOnMac = (ctx: DeviceMachineContext, session: string): SelfUpload => ({
  probe: (path, headBytes) =>
    Effect.map(
      asked(ctx, session, DEVICE_AGENT_REQUEST_KIND.PROBE_FILE, {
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
        ctx,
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

const ownsSession = (ctx: DeviceMachineContext, session: string) =>
  Effect.map(pinOfSession(ctx, session), Option.isSome);

const openPlace = <A, E, R, B, EB, RB>(
  ctx: DeviceMachineContext,
  ask: MachineOpen<B, EB, RB>,
  use: (opened: OpenedPlace, beside: B) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const [layout, beside] = yield* Effect.all(
      [layoutOf(ctx, ask.agent.userId, ask.agent, agentPlaceOf(ask.agent)), ask.beside],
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
  });

const findPlace = (ctx: DeviceMachineContext, session: string) =>
  Effect.gen(function* () {
    const pin = yield* pinOfSession(ctx, session);

    if (Option.isNone(pin)) return Option.none<FoundPlace>();
    const { userId, agentId } = pin.value;
    const launch = yield* stored(ctx, latestDeviceAgentLaunch(userId, agentId));
    const place = macPlace(session, agentId);

    const payload = Option.flatMap(launch, (line) =>
      Option.getSuccess(Schema.decodeUnknownResult(deviceAgentLaunchPayloadSchema)(line.payload)),
    );

    const mark = Option.map(payload, (read) => ({
      firstSequence: read.firstSequence,
      ...(read.fingerprint !== undefined && { fingerprint: read.fingerprint }),
    }));

    const live =
      Option.isSome(launch) && Option.isSome(mark) && !launch.value.settled && !launch.value.stopped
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
  });

const recordRunner = (
  ctx: DeviceMachineContext,
  place: Parameters<AgentMachineService["recordRunner"]>[0],
  record: Parameters<AgentMachineService["recordRunner"]>[1],
) =>
  Effect.gen(function* () {
    if (record.kind === RUNNER_RECORD.RUNNING) return;
    const pin = yield* pinOfPlace(ctx, macPlace(place.session, place.agentId));
    const launch = yield* stored(ctx, latestDeviceAgentLaunch(pin.userId, pin.agentId));

    if (Option.isNone(launch) || launch.value.settled || launch.value.stopped) return;
    yield* queued(ctx, pin, { kind: DEVICE_AGENT_LINE_KIND.STOP, payload: {} });
  });

const writeFiles = (
  ctx: DeviceMachineContext,
  place: MachinePlace,
  files: readonly SandboxFile[],
) =>
  Effect.flatMap(pinOfPlace(ctx, place), (pin) =>
    Effect.andThen(
      refuseAway(ctx, pin),
      Effect.forEach(
        filesLines(files),
        (line) =>
          queued(ctx, pin, {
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
  );

const fetchFiles = (
  ctx: DeviceMachineContext,
  place: MachinePlace,
  files: readonly StoredRunnerLineFile[],
) =>
  Effect.flatMap(fileFetches(files), (fetches) =>
    fetchesMissed(fetches, (fetch) =>
      Effect.map(
        asked(
          ctx,
          place.session,
          DEVICE_AGENT_REQUEST_KIND.FETCH_FILE,
          { path: fetch.path, url: fetch.url, mode: fetch.mode, byteCount: fetch.byteCount },
          MAC_MACHINE.FETCH_WAIT,
        ),
        (answer) => answer.kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE && answer.fetched,
      ),
    ),
  );

const launchRunner = <A, E, R, EL, RL, ES = never, RS = never>(
  ctx: DeviceMachineContext,
  place: MachinePlace,
  launch: RunnerLaunch<A, E, R, EL, RL, ES, RS>,
) =>
  Effect.gen(function* () {
    const pin = yield* pinOfPlace(ctx, place);
    yield* refuseAway(ctx, pin);

    const read = Effect.gen(function* () {
      const agent = yield* stored(ctx, readAgent(pin.userId, pin.agentId));

      const none = {
        agent,
        repository: undefined,
        checkout: Exit.succeed(undefined),
        beside: [],
        startBranch: null,
      };

      if (Option.isNone(agent)) return none;
      const launched = yield* Effect.exit(launchedRepository(agent.value));

      if (Exit.isFailure(launched)) return { ...none, checkout: Exit.failCause(launched.cause) };
      const repository = launched.value;

      if (repository === undefined) return none;
      const target = { userId: pin.userId, conversationId: agent.value.conversationId };
      const keepsIdentity = yield* registered(ctx, pin, DEVICE_CAPABILITY.KEEPS_IDENTITY);

      const [checkout, beside, startBranch] = yield* Effect.all(
        [
          Effect.exit(launchCheckoutRead(target, agent.value, repository, keepsIdentity)),
          agent.value.cwd === null
            ? Effect.succeed([])
            : besideRepositories(agent.value, repository),
          stored(ctx, launchedBranch(agent.value, repository)),
        ],
        { concurrency: "unbounded" },
      );

      return { agent, repository, checkout, beside, startBranch };
    });

    const [, ready, { agent, repository = null, checkout, beside, startBranch }, ring] =
      yield* Effect.all([launch.started ?? Effect.void, launch.ready, read, ctx.keyRing], {
        concurrency: "unbounded",
      });

    if (Option.isNone(agent)) return yield* new LaunchRefused({ reason: "no agent" });

    if (repository !== null && !(yield* signsInOwnGithub(ctx, pin))) {
      yield* Effect.ignore(launch.abandon(ready));

      return yield* new LaunchRefused({ reason: "host predates its own github sign-in" });
    }

    const id = randomUUID();
    const handle: RunnerHandle = { ...place, command: id };
    yield* Effect.gen(function* () {
      const reads = yield* checkout;
      const layout = yield* layoutOfPin(ctx, pin);
      const { mark } = launch;
      const lines = yield* launch.firstLines(ready, handle);

      const sealedSecrets = sealMacLaunchSecrets(
        ring,
        { userId: pin.userId, agentId: pin.agentId },
        Redacted.make(encodeSecrets({ env: launch.env, stdin: lines ?? "" })),
      );

      const { cwd } = agent.value;

      const payload: DeviceAgentLaunchPayload = {
        checkoutPath:
          repository === null || cwd === null
            ? layout.checkoutPath
            : deviceAgentRepositoryPath(
                workspaceRootOf(layout.checkoutPath, [repository]),
                repository,
              ),
        repository,
        startBranch,
        firstSequence: mark.firstSequence,
        ...(mark.fingerprint !== undefined && { fingerprint: mark.fingerprint }),
        ...(reads !== undefined && {
          identity: reads.identity,
          defaultBranch: reads.defaultBranch,
        }),
        ...(repository !== null &&
          cwd !== null && {
            workspace: {
              cwd: layout.cwd,
              repositories: [
                { repository, branch: startBranch ?? reads?.defaultBranch ?? null },
                ...beside,
              ],
            },
          }),
      };

      yield* queued(ctx, pin, {
        id,
        kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
        payload: encodeLaunchPayload(payload),
        sealedSecrets,
      });
    }).pipe(Effect.tapError(() => Effect.ignore(launch.abandon(ready))));

    return { handle, ready };
  });

const writeLine = (ctx: DeviceMachineContext, handle: RunnerHandle, text: string) =>
  Effect.gen(function* () {
    const pin = yield* pinOfPlace(ctx, handle);

    if (yield* runnerEnded(ctx, pin, handle)) {
      return yield* new SandboxGone({});
    }

    yield* refuseAway(ctx, pin);
    yield* queued(ctx, pin, stdinLine(text));
  });

const wroteLine = (ctx: DeviceMachineContext, handle: RunnerHandle, text: string) =>
  Effect.flatMap(pinOfPlace(ctx, handle), (pin) =>
    stored(ctx, deviceAgentLineQueuedAfter(pin.userId, handle.command, stdinLine(text))),
  );

const runnerExit = (
  ctx: DeviceMachineContext,
  handle: RunnerHandle,
  within: Duration.Duration = MAC_MACHINE.EXIT_WAIT,
) =>
  Effect.gen(function* () {
    const pin = yield* pinOfPlace(ctx, handle);

    const settled = yield* heldUntil(
      exitOf(ctx, pin, handle),
      (exit) => exit !== null,
      deviceTopics(pin.userId),
      MAC_MACHINE.POLL,
      within,
    );

    return Option.match(settled, { onNone: () => null, onSome: ({ read }) => read });
  });

const killRunner = (ctx: DeviceMachineContext, handle: RunnerHandle) =>
  Effect.gen(function* () {
    const pin = yield* pinOfPlace(ctx, handle);

    if (yield* runnerEnded(ctx, pin, handle)) return;
    yield* queued(ctx, pin, { kind: DEVICE_AGENT_LINE_KIND.STOP, payload: {} });
  });

const readFile = (ctx: DeviceMachineContext, session: string, path: string, bound: number) =>
  Effect.map(
    asked(ctx, session, DEVICE_AGENT_REQUEST_KIND.READ_FILE, {
      path,
      maxBytes: Math.min(bound, DEVICE_AGENT_BOUNDS.MAX_ANSWER_BYTES) + 1,
    }),
    (answer) =>
      answer.kind === DEVICE_AGENT_REQUEST_KIND.READ_FILE && answer.bytes !== null
        ? answer.bytes
        : undefined,
  );

const checkoutPathOf = (ctx: DeviceMachineContext, session: string) =>
  Effect.gen(function* () {
    const pin = yield* pinOfSession(ctx, session);

    if (Option.isNone(pin)) return yield* unavailable();

    return (yield* layoutOfPin(ctx, pin.value)).checkoutPath;
  });

const writeFile = (
  ctx: DeviceMachineContext,
  session: string,
  file: { readonly name: string; readonly contents: Uint8Array },
) =>
  Effect.gen(function* () {
    const pin = yield* pinOfSession(ctx, session);

    if (Option.isNone(pin)) return yield* unavailable();
    yield* refuseAway(ctx, pin.value);
    const { userId } = pin.value;
    const layout = yield* layoutOfPin(ctx, pin.value);
    const path = `${layout.attachments}/${file.name}`;
    const id = randomUUID();

    yield* queued(ctx, pin.value, {
      id,
      kind: DEVICE_AGENT_LINE_KIND.FILES,
      payload: encodeFilesPayload({
        files: [{ path, mode: ATTACHMENT_FILE_MODE, contents: file.contents }],
      }),
    });

    const settled = yield* heldUntil(
      exitOfLine(ctx, pin.value, id),
      (exit) => exit !== null,
      deviceTopics(userId),
      MAC_MACHINE.POLL,
      MAC_MACHINE.ANSWER_WAIT,
    ).pipe(
      Effect.ensuring(Effect.ignore(stored(ctx, withdrawUnclaimedDeviceAgentLine(userId, id)))),
    );

    if (Option.isNone(settled)) return yield* unavailable();
    const exit = settled.value.read;

    if (exit !== 0 && exit !== COMMAND_GONE) return yield* unavailable();

    return path;
  });

const diffCheckout = (ctx: DeviceMachineContext, session: string, range: CheckoutDiffRange) =>
  Effect.gen(function* () {
    const pin = yield* pinOfSession(ctx, session);
    const missing: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.MISSING };

    if (Option.isNone(pin)) return missing;
    yield* refuseAway(ctx, pin.value);

    if (!(yield* registered(ctx, pin.value, DEVICE_CAPABILITY.DIFF_CHECKOUT))) {
      const unsupported: CheckoutDiffOutcome = { outcome: CHECKOUT_DIFF_OUTCOME.UNSUPPORTED };

      return unsupported;
    }

    const answer = yield* asked(
      ctx,
      session,
      DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT,
      {
        from: range.from,
        to: range.to,
        ...(pin.value.cwd !== null &&
          pin.value.repository !== null && { repository: pin.value.repository }),
      },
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
  });

const selfUpload = (ctx: DeviceMachineContext, session: string) =>
  Effect.gen(function* () {
    const pin = yield* pinOfSession(ctx, session);

    if (Option.isNone(pin) || !(yield* registered(ctx, pin.value, DEVICE_CAPABILITY.UPLOAD_FILE))) {
      return undefined;
    }

    return uploadOnMac(ctx, session);
  });

function deviceMachineOver(ctx: DeviceMachineContext): DeviceMachineService {
  return {
    owns: (session) => ownsSession(ctx, session),
    layout: (agent) => layoutOf(ctx, agent.userId, agent, agentPlaceOf(agent)),
    open: (ask, use) => openPlace(ctx, ask, use),
    findPlace: (_userId, session) => findPlace(ctx, session),
    recordRunner: (place, record) => recordRunner(ctx, place, record),
    writeGitHubCredentials: () => Effect.void,
    resume: (found) =>
      found.running === undefined
        ? Effect.fail(unavailable())
        : Effect.succeed({ place: found.running, created: false }),
    wake: () => Effect.void,
    stop: () => Effect.void,
    discard: () => Effect.void,
    writeHomeFiles: () => Effect.fail(new LaunchRefused({ reason: "no home files on a device" })),
    writeFiles: (place, files) => writeFiles(ctx, place, files),
    fetchFiles: (place, files) => fetchFiles(ctx, place, files),
    checkOutMissing: () => Effect.void,
    launchRunner: (place, launch) => launchRunner(ctx, place, launch),
    writeLine: (handle, text) => writeLine(ctx, handle, text),
    wrote: (handle, text) => wroteLine(ctx, handle, text),
    runnerExit: (handle, within) => runnerExit(ctx, handle, within),
    kill: (handle) => killRunner(ctx, handle),
    onSession: (session) =>
      Effect.succeed({
        readFile: (path, bound) => readFile(ctx, session, path, bound),
        checkoutPath: checkoutPathOf(ctx, session),
        writeFile: (file) => writeFile(ctx, session, file),
        diffCheckout: (range) => diffCheckout(ctx, session, range),
        renderRecordingGif: () => Effect.succeed(undefined),
        renderComparison: () => Effect.succeed(undefined),
        selfUpload: selfUpload(ctx, session),
      }),
  };
}

export const deviceMachine: Effect.Effect<DeviceMachineService, never, DatabaseServices> =
  Effect.gen(function* () {
    const context = yield* Effect.context<DatabaseServices>();
    const environment = yield* Effect.serviceOption(HostedEnvironment);

    return deviceMachineOver({
      database: context,
      keyRing: keyRingOf(Option.getOrUndefined(environment)?.providerKeyEncryptionKeys),
    });
  });
