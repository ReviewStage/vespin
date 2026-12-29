import { GATEWAY_ENV, INPUT_LINE, type InputLine } from "@repo/agent-runner/protocol";
import type {
  DeviceAgentBeat,
  DeviceAgentClaimedLine,
  DeviceAgentDevice,
  DeviceAgentUpdate,
  HostedDeviceAgentClient,
} from "@repo/features";
import { DEVICE_BEAT } from "@repo/features/agent-wire";
import {
  CHECKOUT_IDENTITY_EXIT,
  CHECKOUT_IDENTITY_KEPT_SCRIPT,
  type CheckoutIdentity,
  checkoutIdentityEnv,
} from "@repo/features/checkout-identity";
import {
  DEVICE_AGENT_BOUNDS,
  DEVICE_AGENT_LINE_KIND,
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
  DEVICE_SETUP,
  type DeviceAgentLaunchSecrets,
  type DeviceAgentLayout,
  type DeviceAgentLine,
  type DeviceAgentRelease,
  type DeviceAgentRequest,
  type DeviceAgentRoots,
  type DeviceAgentWorkspace,
  type DeviceLaunchStep,
  type DeviceLaunchUnstarted,
  deviceAgentAttachmentsFolder,
  deviceAgentFilesPayloadSchema,
  deviceAgentLaunchPayloadSchema,
  deviceAgentLayoutIn,
  deviceAgentRepositoryPath,
  deviceAgentStdinPayloadSchema,
  deviceAgentsFolder,
  deviceAgentTempFolder,
} from "@repo/features/device-agent-wire";
import { shellQuoted } from "@repo/features/shell-quote";
import type { Composer } from "@repo/host/composer";
import type { HostKernel } from "@repo/host/host-kernel";
import {
  Environment,
  LocalAgentClisUnavailable,
  LocalAgentPlatform,
  Reporter,
} from "@repo/host/seams";
import { sameRepository } from "@repo/wire";
import { cappedExponential } from "@repo/wire/effect";
import {
  Clock,
  Config,
  Duration,
  Effect,
  Exit,
  Fiber,
  FiberMap,
  FiberSet,
  Option,
  Path,
  Queue,
  Result,
  Schedule,
  Schema,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import { agentOnBox } from "./local-agent-box.js";
import { LAUNCH_NOTE, notedFirstLines, sessionResumed } from "./local-agent-first-lines.js";
import {
  agentPlaces,
  answeredLocalAgentRequest,
  type HostAnchors,
  sharedFilesOwned,
  writtenAgentFile,
} from "./local-agent-requests.js";
import {
  forgetOwnedAgent,
  forgetRunnerGroup,
  keepOwnedAgent,
  keepRunnerGroup,
} from "./local-agent-state.js";
import { AGY_PROBE, agyFromProbe } from "./local-agy.js";
import { keepSetupStatus, SETUP_STEP, type SetupStep } from "./setup-status.js";

const RETRY_AFTER = {
  FIRST: Duration.seconds(5),
  LONGEST: Duration.minutes(5),
} as const;

const RETRY = cappedExponential(RETRY_AFTER.FIRST, RETRY_AFTER.LONGEST);

const SETUP_RETRY = Duration.minutes(1);

const SETUP_DEADLINE = Duration.minutes(45);

const SETUP_OVERDUE = `Setting up the agents' tools didn't finish in ${Duration.toMinutes(SETUP_DEADLINE)} minutes`;

const BEAT_EVERY = Duration.millis(DEVICE_BEAT.EVERY_MS);

const BEAT_DEADLINE = Duration.seconds(5);

const REREAD = Duration.seconds(2);

const KILL_GRACE = Duration.seconds(3);

const WORKTREE_DEADLINE = Duration.millis(DEVICE_AGENT_BOUNDS.WORKTREE_MS);

const NOT_STARTED = 1;

const WORKTREES_AT_ONCE = 4;

const SIGN_IN_CHECK_DEADLINE = Duration.minutes(2);

const POSIX_SHELL = "/bin/sh";

const VARIABLE = {
  HOME: "HOME",
  TMPDIR: "TMPDIR",
  SHELL: "SHELL",
  USER: "USER",
  LOGNAME: "LOGNAME",
  LANG: "LANG",
  PATH: "PATH",
  SSH_AUTH_SOCK: "SSH_AUTH_SOCK",
  DBUS_SESSION_BUS_ADDRESS: "DBUS_SESSION_BUS_ADDRESS",
  XDG_RUNTIME_DIR: "XDG_RUNTIME_DIR",
} as const;

const HANDED_ON = [
  VARIABLE.HOME,
  VARIABLE.SHELL,
  VARIABLE.USER,
  VARIABLE.LOGNAME,
  VARIABLE.LANG,
  VARIABLE.TMPDIR,
  VARIABLE.DBUS_SESSION_BUS_ADDRESS,
  VARIABLE.XDG_RUNTIME_DIR,
];

const GATEWAY_NAMES: readonly string[] = Object.values(GATEWAY_ENV);

const GATEWAY_MARK = "--vespin-gateway--";

const GATEWAY_PRINT = [
  `const names = ${JSON.stringify(GATEWAY_NAMES)};`,
  "const held = names.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []));",
  `process.stdout.write(${JSON.stringify(GATEWAY_MARK)} + JSON.stringify(Object.fromEntries(held)));`,
].join(" ");

const decodeGateway = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

function gatewayPrinted(printed: string): Readonly<Record<string, string>> {
  const at = printed.lastIndexOf(GATEWAY_MARK);

  if (at === -1) return {};
  const read = Option.getOrElse(decodeGateway(printed.slice(at + GATEWAY_MARK.length)), () => ({}));

  return Object.fromEntries(
    Object.entries(read).filter(([name, value]) => GATEWAY_NAMES.includes(name) && value !== ""),
  );
}

type DeviceSetupRegister = Pick<DeviceAgentDevice, "setup" | "setupFailure">;

const decodeLaunch = Schema.decodeUnknownOption(deviceAgentLaunchPayloadSchema);

const foundOr = <A>(read: Effect.Effect<A, PlatformError>, absent: A) =>
  read.pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(absent)),
    Effect.catchReason("PlatformError", "BadResource", () => Effect.succeed(absent)),
  );

type LaunchPayload = typeof deviceAgentLaunchPayloadSchema.Type;

interface LaunchFolders {
  readonly cwd: string;
  readonly checkoutPath: string;
}

function launchFolders(
  layout: DeviceAgentLayout,
  { repository, workspace }: LaunchPayload,
): LaunchFolders | undefined {
  if (workspace === undefined) {
    return { cwd: layout.checkoutPath, checkoutPath: layout.checkoutPath };
  }

  if (repository === null) return undefined;
  const checkoutPath = deviceAgentRepositoryPath(layout.folder, repository);
  const { cwd } = workspace;

  return cwd === checkoutPath || cwd === layout.folder ? { cwd, checkoutPath } : undefined;
}

const decodeStdin = Schema.decodeUnknownOption(deviceAgentStdinPayloadSchema);

const RETIRE_LINE = `${JSON.stringify({ type: INPUT_LINE.RETIRE } satisfies InputLine)}\n`;
const decodeFiles = Schema.decodeUnknownOption(deviceAgentFilesPayloadSchema);

type LocalAgentClient = Pick<
  HostedDeviceAgentClient,
  | "register"
  | "beat"
  | "lines"
  | "claimLine"
  | "lineStep"
  | "settleLine"
  | "requests"
  | "claimRequest"
  | "answerRequest"
>;

export interface LocalAgentsUpdate {
  readonly beating: Effect.Effect<DeviceAgentUpdate | undefined>;
  readonly heard: (release: DeviceAgentRelease | undefined) => Effect.Effect<void>;
  readonly waiting: Effect.Effect<boolean>;
  readonly switched: (beat: Effect.Effect<unknown>) => Effect.Effect<boolean>;
}

export interface LocalAgentsDependencies {
  kernel: Pick<HostKernel, "stateRoot" | "createId">;
  deviceId: string;
  switchedOn: Stream.Stream<boolean>;
  client: LocalAgentClient;
  update?: LocalAgentsUpdate | undefined;
  imagePinned?: ((digest: string) => Effect.Effect<void>) | undefined;
  working?: SubscriptionRef.SubscriptionRef<boolean> | undefined;
}

interface Runner {
  readonly lineId: string;
  readonly stdin: Queue.Queue<string>;
  readonly handle: ChildProcessSpawner.ChildProcessHandle;
  readonly exited: Fiber.Fiber<void>;
}

interface HeardBeat {
  readonly beat: DeviceAgentBeat;
  readonly ran: ReadonlyMap<string, Runner>;
  readonly knew: ReadonlySet<string>;
}

type LocalAgentServices =
  | Environment
  | Reporter
  | LocalAgentPlatform
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient;

export function composeLocalAgents(
  dependencies: LocalAgentsDependencies,
): Effect.Effect<Composer, never, LocalAgentServices> {
  return Effect.gen(function* () {
    const { report } = yield* Reporter;
    const platform = yield* LocalAgentPlatform;

    const services = yield* Effect.context<
      | ChildProcessSpawner.ChildProcessSpawner
      | FileSystem.FileSystem
      | Path.Path
      | HttpClient.HttpClient
    >();

    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const environment = yield* Environment;

    const home = yield* Effect.orDie(
      Config.option(Config.String(VARIABLE.HOME)).parse(environment),
    );

    const shell = yield* Effect.orDie(
      Config.withDefault(Config.String(VARIABLE.SHELL), "/bin/zsh").parse(environment),
    );

    const handedOn: Record<string, string> = {};

    for (const name of [...HANDED_ON, VARIABLE.PATH]) {
      const value = yield* Effect.orDie(Config.option(Config.String(name)).parse(environment));

      if (Option.isSome(value)) handedOn[name] = value.value;
    }

    const sshAgent = Option.match(
      yield* Effect.orDie(Config.option(Config.String(VARIABLE.SSH_AUTH_SOCK)).parse(environment)),
      {
        onNone: (): Readonly<Record<string, string>> => ({}),
        onSome: (socket) => ({ [VARIABLE.SSH_AUTH_SOCK]: socket }),
      },
    );

    const { kernel, deviceId, switchedOn, client } = dependencies;

    const rootsOf = (home: string): DeviceAgentRoots => ({
      agentsFolder: deviceAgentsFolder(home),
      tempFolder: deviceAgentTempFolder(platform.tempFolder),
      attachmentsFolder: deviceAgentAttachmentsFolder(kernel.stateRoot),
    });

    const layoutIn = (home: string, agentId: string) => deviceAgentLayoutIn(rootsOf(home), agentId);

    const anchorsOf = (home: string): HostAnchors => [home, kernel.stateRoot, platform.tempFolder];

    const sharedFilesSecured = (layout: DeviceAgentLayout) =>
      Effect.gen(function* () {
        yield* fileSystem.makeDirectory(layout.sharedFiles, { recursive: true, mode: 0o700 });

        if (!(yield* sharedFilesOwned(layout))) return false;

        for (const place of [path.dirname(layout.sharedFiles), layout.sharedFiles]) {
          yield* fileSystem.chmod(place, 0o700);
        }

        return true;
      }).pipe(Effect.orElseSucceed(() => false));

    const asked = <A>(call: Effect.Effect<A, never, HttpClient.HttpClient>) =>
      Effect.provideContext(call, services);

    const gate = yield* SubscriptionRef.make(false);

    const gateStands = (open: boolean) =>
      SubscriptionRef.changes(gate).pipe(
        Stream.filter((now) => now === open),
        Stream.runHead,
        Effect.asVoid,
      );

    const beat = Effect.flatMap(
      dependencies.update?.beating ?? Effect.succeed(undefined),
      (updating) => asked(client.beat(deviceId, updating)),
    ).pipe(
      Effect.tap((answer) =>
        answer?.image === undefined || dependencies.imagePinned === undefined
          ? Effect.void
          : dependencies.imagePinned(answer.image),
      ),
    );

    const timedBeat = <A>(beat: Effect.Effect<A | undefined>) =>
      Effect.map(Effect.timeoutOption(beat, BEAT_DEADLINE), Option.getOrUndefined);

    const presence = (beaten: Effect.Effect<unknown> = timedBeat(beat)) =>
      Effect.scoped(
        Effect.gen(function* () {
          if (!(yield* SubscriptionRef.get(gate))) return;
          yield* Effect.forkScoped(Effect.repeat(beaten, Schedule.fixed(BEAT_EVERY)));
          yield* gateStands(false);
        }),
      );

    const keptStatus = (step: SetupStep, failure?: string) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) =>
        keepSetupStatus(kernel.stateRoot, {
          step,
          at,
          ...(failure === undefined ? undefined : { failure }),
        }),
      ).pipe(Effect.provideContext(services));

    const readyForOpening = (
      registered: (
        setup: DeviceSetupRegister,
      ) => Effect.Effect<boolean, never, HttpClient.HttpClient>,
    ) =>
      Effect.gen(function* () {
        let failure: string | undefined;
        let tries = 0;

        for (;;) {
          const ready = yield* Effect.scoped(
            Effect.gen(function* () {
              const scope = yield* Effect.scope;

              const standing: DeviceSetupRegister =
                failure === undefined
                  ? { setup: DEVICE_SETUP.PREPARING }
                  : { setup: DEVICE_SETUP.FAILED, setupFailure: failure };

              const preparing = asked(registered(standing)).pipe(
                Effect.tap(() =>
                  failure === undefined ? keptStatus(SETUP_STEP.SETTING_UP) : Effect.void,
                ),
                Effect.andThen(Effect.forkIn(presence(), scope)),
                Effect.asVoid,
              );

              return yield* Effect.result(
                platform.clis.ready(preparing).pipe(
                  Effect.timeoutOrElse({
                    duration: SETUP_DEADLINE,
                    orElse: () => new LocalAgentClisUnavailable({ detail: SETUP_OVERDUE }),
                  }),
                ),
              );
            }),
          );

          if (Result.isSuccess(ready)) return true;
          tries += 1;
          report(`the local agents' setup failed: ${ready.failure.detail}`, { attempt: tries });
          failure = ready.failure.detail;
          yield* keptStatus(SETUP_STEP.FAILED, failure);
          yield* asked(registered({ setup: DEVICE_SETUP.FAILED, setupFailure: failure }));

          const waited = yield* Effect.race(
            Effect.as(presence(), false),
            Effect.as(Effect.sleep(SETUP_RETRY), true),
          );

          if (!waited) return false;
        }
      });

    const loginPath = Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* ChildProcess.make(shell, ["-l", "-c", 'printf %s "$PATH"'], {
          stdin: "ignore",
          forceKillAfter: KILL_GRACE,
        });

        const printed = yield* Stream.mkString(Stream.decodeText(handle.stdout));
        yield* handle.exitCode;

        return printed;
      }),
    ).pipe(
      Effect.timeoutOption(Duration.seconds(10)),
      Effect.map(Option.filter((printed) => printed.length > 0)),
      Effect.orElseSucceed(() => Option.none<string>()),
    );

    const agyFoundOn = (variables: Readonly<Record<string, string>>) =>
      Effect.scoped(
        Effect.gen(function* () {
          const handle = yield* ChildProcess.make(POSIX_SHELL, ["-c", AGY_PROBE], {
            env: variables,
            extendEnv: false,
            stdin: "ignore",
            forceKillAfter: KILL_GRACE,
          });

          const printed = yield* Stream.mkString(Stream.decodeText(handle.stdout));
          const code = yield* handle.exitCode;

          return code === 0 ? agyFromProbe(printed) : undefined;
        }),
      ).pipe(
        Effect.timeoutOption(Duration.seconds(10)),
        Effect.map(Option.getOrUndefined),
        Effect.orElseSucceed(() => undefined),
      );

    const shellEnvironment = Effect.map(
      loginPath,
      (loginShellPath) =>
        ({
          ...handedOn,
          ...Option.match(loginShellPath, {
            onNone: () => ({}),
            onSome: (value) => ({ [VARIABLE.PATH]: value }),
          }),
        }) satisfies Readonly<Record<string, string>>,
    );

    const gatewayVariables = Effect.scoped(
      Effect.gen(function* () {
        const print = `exec ${shellQuoted(platform.tools.node)} -e ${shellQuoted(GATEWAY_PRINT)}`;

        const handle = yield* ChildProcess.make(shell, ["-l", "-i", "-c", print], {
          stdin: "ignore",
          forceKillAfter: KILL_GRACE,
        });

        const printed = yield* Stream.mkString(Stream.decodeText(handle.stdout));
        yield* handle.exitCode;

        return gatewayPrinted(printed);
      }),
    ).pipe(
      Effect.timeoutOption(Duration.seconds(10)),
      Effect.map(Option.getOrElse(() => ({}))),
      Effect.orElseSucceed((): Readonly<Record<string, string>> => ({})),
    );

    const claimTokens = new Map<string, string>();

    const follow = (
      folder: string,
      shellVariables: Readonly<Record<string, string>>,
      gateway: Readonly<Record<string, string>>,
    ) =>
      Effect.gen(function* () {
        const workers = yield* FiberMap.make<string>();
        const mailboxes = new Map<string, Queue.Queue<DeviceAgentClaimedLine>>();
        const runners = new Map<string, Runner>();

        const workingTold = Effect.suspend(() =>
          dependencies.working === undefined
            ? Effect.void
            : SubscriptionRef.set(dependencies.working, runners.size > 0),
        );

        yield* Effect.addFinalizer(() =>
          dependencies.working === undefined
            ? Effect.void
            : SubscriptionRef.set(dependencies.working, false),
        );
        const starting = new Set<string>();
        const claiming = yield* Semaphore.make(1);
        const stopping = yield* FiberSet.make();
        let paused = false;
        let undelivered = 0;

        const answering = yield* FiberSet.make();
        const makingBeside = yield* FiberMap.make<string>();

        const settle = (id: string, exitCode?: number) =>
          asked(client.settleLine(deviceId, id, exitCode));

        const stepReported = (agentScope: Scope.Scope, id: string, step: DeviceLaunchStep) =>
          Effect.asVoid(Effect.forkIn(asked(client.lineStep(deviceId, id, step)), agentScope));

        const notStarted = (id: string, unstarted?: DeviceLaunchUnstarted) =>
          asked(client.settleLine(deviceId, id, NOT_STARTED, unstarted));

        const madeWorktree = (
          agentId: string,
          worktree: string,
          repository: string | null,
          branch: string | null,
          fetching: Effect.Effect<void>,
        ) =>
          Effect.gen(function* () {
            if (yield* fileSystem.exists(path.join(worktree, ".git"))) return true;

            if (repository === null) {
              yield* fileSystem.makeDirectory(worktree, { recursive: true });

              return true;
            }

            yield* fetching;

            const script = platform.worktreeScript({
              home: folder,
              repository,
              worktree,
              agentId,
              branch,
            });

            const finished = yield* Effect.scoped(
              Effect.flatMap(
                ChildProcess.make("/bin/bash", ["-c", script], {
                  cwd: folder,
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                  forceKillAfter: KILL_GRACE,
                }),
                (handle) => handle.exitCode,
              ),
            ).pipe(Effect.timeoutOption(WORKTREE_DEADLINE));

            if (Option.isNone(finished)) {
              report(
                `a local agent's repository was not made within ${Duration.toMinutes(WORKTREE_DEADLINE)} minutes, so its launch was given up`,
              );

              return false;
            }

            return Number(finished.value) === 0;
          }).pipe(Effect.orElseSucceed(() => false));

        const identityKept = (worktree: string, identity: CheckoutIdentity | undefined) => {
          const run = agentOnBox(
            {
              command: "/bin/bash",
              args: ["-c", CHECKOUT_IDENTITY_KEPT_SCRIPT],
              env: {
                ...shellVariables,
                ...(identity === undefined ? undefined : checkoutIdentityEnv(identity)),
              },
            },
            platform.clis.paths.gh,
          );

          return Effect.scoped(
            Effect.flatMap(
              ChildProcess.make(run.command, [...run.args], {
                cwd: worktree,
                env: run.env,
                extendEnv: false,
                stdin: "ignore",
                stdout: "ignore",
                stderr: "ignore",
                forceKillAfter: KILL_GRACE,
              }),
              (handle) => handle.exitCode,
            ),
          ).pipe(
            Effect.timeoutOption(WORKTREE_DEADLINE),
            Effect.map((finished) =>
              Option.isSome(finished) ? Number(finished.value) : undefined,
            ),
            Effect.orElseSucceed(() => undefined),
          );
        };

        const signInReaches = (repository: string) =>
          Effect.gen(function* () {
            const run = agentOnBox(
              {
                command: "/bin/bash",
                args: ["-c", platform.repositoryReachedScript(repository)],
                env: { ...shellVariables, ...sshAgent },
              },
              platform.clis.paths.gh,
            );

            const code = yield* Effect.scoped(
              Effect.flatMap(
                ChildProcess.make(run.command, [...run.args], {
                  cwd: folder,
                  env: run.env,
                  extendEnv: false,
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                  forceKillAfter: KILL_GRACE,
                }),
                (handle) => handle.exitCode,
              ),
            ).pipe(Effect.timeoutOption(SIGN_IN_CHECK_DEADLINE));

            return Option.isSome(code) && Number(code.value) === 0;
          }).pipe(Effect.orElseSucceed(() => false));

        const workExists = (checkoutPath: string, withRepository: boolean) =>
          Effect.orElseSucceed(
            fileSystem.exists(withRepository ? path.join(checkoutPath, ".git") : checkoutPath),
            () => false,
          );

        const madeBeside = (
          agentId: string,
          layout: DeviceAgentLayout,
          { repository, branch }: DeviceAgentWorkspace["repositories"][number],
          identity: CheckoutIdentity | undefined,
        ) =>
          Effect.gen(function* () {
            const worktree = deviceAgentRepositoryPath(layout.folder, repository);

            if (!(yield* workExists(worktree, true)) && !(yield* signInReaches(repository))) {
              return report(
                "one of a local agent's other repositories is not reached on this machine's own GitHub sign-in, so it was left out",
              );
            }

            if (!(yield* madeWorktree(agentId, worktree, repository, branch, Effect.void))) {
              return report("one of a local agent's other repositories could not be made");
            }

            if ((yield* identityKept(worktree, identity)) !== 0) {
              report(
                "a local agent's commit identity could not be set in one of its other repositories",
              );
            }
          });

        const launched = (
          agentId: string,
          line: DeviceAgentLine,
          secrets: DeviceAgentLaunchSecrets | undefined,
          agentScope: Scope.Scope,
        ) =>
          Effect.gen(function* () {
            const layout = layoutIn(folder, agentId);
            const payload = decodeLaunch(line.payload);

            const folders = Option.getOrUndefined(
              Option.map(payload, (read) => launchFolders(layout, read)),
            );

            if (
              Option.isNone(payload) ||
              secrets === undefined ||
              folders === undefined ||
              payload.value.checkoutPath !== folders.checkoutPath
            ) {
              return yield* notStarted(line.id);
            }

            const { cwd, checkoutPath } = folders;
            const { repository, identity, workspace } = payload.value;
            const withRepository = repository !== null;
            yield* keepOwnedAgent(kernel.stateRoot, agentId);
            const worked = yield* workExists(checkoutPath, withRepository);
            const cleared = sessionResumed(secrets.stdin) && !worked;

            if (cleared) {
              report("a local agent's folder was cleared since its last turn, so it starts afresh");
            }

            if (withRepository && !worked && !(yield* signInReaches(repository))) {
              report(
                "a local agent's repository is not reached on this machine's own GitHub sign-in, so its launch was not started",
              );

              return yield* notStarted(line.id, DEVICE_LAUNCH_UNSTARTED.GITHUB_SIGN_IN);
            }

            const made = yield* madeWorktree(
              agentId,
              checkoutPath,
              repository,
              payload.value.startBranch ?? payload.value.defaultBranch ?? null,
              stepReported(agentScope, line.id, DEVICE_LAUNCH_STEP.FETCHING),
            );

            if (!made) return yield* notStarted(line.id);
            yield* stepReported(agentScope, line.id, DEVICE_LAUNCH_STEP.STARTING);

            if (!(yield* sharedFilesSecured(layout))) {
              report(
                "a local agent's shared files folder is not this machine's own and private, so its launch was not started",
              );

              return yield* notStarted(line.id);
            }

            const beside = (workspace?.repositories ?? []).filter(
              (each) => !sameRepository(each.repository, repository),
            );

            yield* FiberMap.run(
              makingBeside,
              agentId,
              Effect.forEach(beside, (each) => madeBeside(agentId, layout, each, identity), {
                concurrency: WORKTREES_AT_ONCE,
                discard: true,
              }),
              { onlyIfMissing: true },
            );

            const runnerScope = yield* Scope.fork(agentScope);

            const kept = withRepository ? yield* identityKept(checkoutPath, identity) : undefined;

            if (withRepository && kept !== 0) {
              yield* Scope.close(runnerScope, Exit.void);
              report(
                kept === CHECKOUT_IDENTITY_EXIT.UNSET
                  ? "a local agent's repository holds no commit identity and its launch carried none, so its launch was not started"
                  : "a local agent's commit identity could not be set in its repository",
              );

              return yield* notStarted(line.id);
            }

            const stdin = yield* Queue.unbounded<string>();
            const encoder = new TextEncoder();
            yield* Scope.addFinalizer(
              runnerScope,
              Effect.provideContext(forgetRunnerGroup(kernel.stateRoot, agentId), services),
            );

            const command = platform.launch({
              agentId,
              folder: layout.folder,
              checkout: checkoutPath,
              node: platform.tools.node,
              bundle: platform.runnerBundle,
              env: {
                ...shellVariables,
                ...sshAgent,
                ...gateway,
                ...platform.runnerEnv,
                ...secrets.env,
              },
            });

            const started = yield* ChildProcess.make(command.command, [...command.args], {
              cwd,
              env: command.env,
              extendEnv: false,
              stdin: {
                stream: Stream.fromQueue(stdin).pipe(Stream.map((text) => encoder.encode(text))),
                endOnDone: false,
              },
              stdout: "ignore",
              stderr: "ignore",
              forceKillAfter: KILL_GRACE,
            }).pipe(Scope.provide(runnerScope), Effect.option);

            if (Option.isNone(started)) {
              yield* Scope.close(runnerScope, Exit.void);

              return yield* notStarted(line.id);
            }

            const handle = started.value;

            const recorded = yield* Effect.option(
              keepRunnerGroup(kernel.stateRoot, agentId, handle.pid),
            );

            if (Option.isNone(recorded)) {
              yield* Scope.close(runnerScope, Exit.void);
              report("a local agent's runner could not be recorded, so its launch was not started");

              return yield* notStarted(line.id);
            }

            yield* Queue.offer(
              stdin,
              notedFirstLines(secrets.stdin, cleared ? [LAUNCH_NOTE.CLEARED] : [], cleared),
            );

            const exited = yield* Effect.gen(function* () {
              const code = yield* Effect.option(handle.exitCode);
              runners.delete(agentId);
              starting.add(line.id);
              yield* Scope.close(runnerScope, Exit.void).pipe(
                Effect.andThen(settle(line.id, Option.getOrUndefined(Option.map(code, Number)))),
                Effect.ensuring(
                  Effect.andThen(
                    Effect.sync(() => starting.delete(line.id)),
                    workingTold,
                  ),
                ),
              );
            }).pipe(Effect.forkIn(agentScope));

            runners.set(agentId, { lineId: line.id, stdin, handle, exited });
            yield* workingTold;
          });

        const ended = (runner: Runner) =>
          Effect.gen(function* () {
            yield* Effect.ignore(runner.handle.kill({ forceKillAfter: KILL_GRACE }));
            yield* Fiber.await(runner.exited);
          });

        const stopped = (agentId: string) =>
          Effect.gen(function* () {
            const runner = runners.get(agentId);

            if (runner === undefined) return;
            yield* ended(runner);
          });

        const sharedGitOf = (worktree: string) =>
          foundOr(fileSystem.readFileString(path.join(worktree, ".git")), "").pipe(
            Effect.map((text) => {
              const linked = /^gitdir: (.+)$/mu.exec(text)?.[1];

              return linked === undefined
                ? Option.none()
                : Option.some(path.resolve(worktree, linked, "..", ".."));
            }),
          );

        const worktreesBeside = (layout: DeviceAgentLayout) =>
          Effect.gen(function* () {
            const owners = yield* foundOr(fileSystem.readDirectory(layout.folder), []);

            const worktrees: string[] = [];

            for (const owner of owners) {
              const names = yield* foundOr(
                fileSystem.readDirectory(path.join(layout.folder, owner)),
                [],
              );

              for (const name of names) {
                const worktree = path.join(layout.folder, owner, name);
                const shared = yield* sharedGitOf(worktree);

                if (
                  Option.exists(shared, (git) => platform.isWorktreeOf(git, `${owner}/${name}`))
                ) {
                  worktrees.push(worktree);
                }
              }
            }

            return worktrees;
          });

        const folderRemoved = (layout: DeviceAgentLayout, worktrees: readonly string[]) =>
          Effect.gen(function* () {
            const shared = yield* Effect.forEach(worktrees, sharedGitOf);

            for (const place of agentPlaces(layout)) {
              yield* fileSystem
                .remove(place, { recursive: true, force: true })
                .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.void));
            }

            for (const git of shared.flatMap(Option.toArray)) {
              yield* Effect.ignore(
                Effect.scoped(
                  Effect.flatMap(
                    ChildProcess.make("git", ["worktree", "prune"], {
                      cwd: git,
                      env: shellVariables,
                      extendEnv: false,
                      stdin: "ignore",
                      stdout: "ignore",
                      stderr: "ignore",
                      forceKillAfter: KILL_GRACE,
                    }),
                    (handle) => handle.exitCode,
                  ),
                ).pipe(Effect.timeoutOption(WORKTREE_DEADLINE)),
              );
            }
          });

        const snapshotSaved = (agentId: string, worktree: string) =>
          Effect.scoped(
            Effect.flatMap(
              ChildProcess.make(
                "/bin/bash",
                ["-c", platform.snapshotScript({ worktree, agentId })],
                {
                  cwd: folder,
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                  forceKillAfter: KILL_GRACE,
                },
              ),
              (handle) => handle.exitCode,
            ),
          ).pipe(
            Effect.timeoutOption(WORKTREE_DEADLINE),
            Effect.map((finished) => Option.isSome(finished) && Number(finished.value) === 0),
            Effect.orElseSucceed(() => false),
          );

        const discarded = (agentId: string) =>
          Effect.gen(function* () {
            yield* stopped(agentId);
            yield* FiberMap.remove(makingBeside, agentId);
            const layout = layoutIn(folder, agentId);
            const worktrees = [layout.checkoutPath, ...(yield* worktreesBeside(layout))];

            for (const worktree of worktrees) {
              if (yield* snapshotSaved(agentId, worktree)) continue;
              report(`a local agent's work could not be saved, so its folder was kept: ${agentId}`);

              return;
            }

            yield* folderRemoved(layout, worktrees);
            yield* forgetOwnedAgent(kernel.stateRoot, agentId);
          }).pipe(
            Effect.catch((error) =>
              Effect.sync(() =>
                report(`a local agent's folder could not be removed: ${agentId}`, {
                  reason: error.reason._tag,
                }),
              ),
            ),
          );

        const wroteFiles = (
          agentId: string,
          files: Option.Option<typeof deviceAgentFilesPayloadSchema.Type>,
        ) =>
          Effect.gen(function* () {
            if (Option.isNone(files)) return false;
            yield* keepOwnedAgent(kernel.stateRoot, agentId);
            const layout = layoutIn(folder, agentId);
            let wroteAll = true;

            for (const file of files.value.files) {
              const fresh = { name: kernel.createId(), write: platform.freshFile };

              if (!(yield* writtenAgentFile(layout, anchorsOf(folder), file, fresh))) {
                wroteAll = false;
              }
            }

            return wroteAll;
          });

        const delivered = (
          agentId: string,
          claimed: DeviceAgentClaimedLine,
          agentScope: Scope.Scope,
        ) =>
          Effect.gen(function* () {
            const { line } = claimed;

            switch (line.kind) {
              case DEVICE_AGENT_LINE_KIND.LAUNCH:
                return yield* Effect.gen(function* () {
                  if (claimed.secretsGone !== true) {
                    yield* stepReported(agentScope, line.id, DEVICE_LAUNCH_STEP.PREPARING);
                  }

                  yield* stopped(agentId);

                  if (claimed.secretsGone === true) return yield* settle(line.id);

                  return yield* launched(agentId, line, claimed.secrets, agentScope);
                }).pipe(Effect.ensuring(Effect.sync(() => starting.delete(line.id))));
              case DEVICE_AGENT_LINE_KIND.MESSAGE:
              case DEVICE_AGENT_LINE_KIND.RETUNE: {
                const text = decodeStdin(line.payload);
                const runner = runners.get(agentId);

                if (Option.isSome(text) && runner !== undefined) {
                  yield* Queue.offer(runner.stdin, text.value.text);
                }

                break;
              }

              case DEVICE_AGENT_LINE_KIND.FILES:
                return yield* settle(
                  line.id,
                  (yield* wroteFiles(agentId, decodeFiles(line.payload))) ? 0 : 1,
                );
              case DEVICE_AGENT_LINE_KIND.STOP:
                yield* stopped(agentId);
                break;
              case DEVICE_AGENT_LINE_KIND.DISCARD:
                yield* discarded(agentId);
                break;
              case DEVICE_AGENT_LINE_KIND.RESTORE:
                return yield* settle(line.id, 1);
            }

            yield* settle(line.id);
          });

        const handedOver = (claimed: DeviceAgentClaimedLine) =>
          Effect.gen(function* () {
            if (claimed.line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH) starting.add(claimed.line.id);
            undelivered += 1;
            yield* Queue.offer(yield* mailboxOf(claimed.line.agentId), claimed);
          });

        const mailboxOf = (agentId: string) =>
          Effect.gen(function* () {
            const kept = mailboxes.get(agentId);

            if (kept !== undefined) return kept;
            const mailbox = yield* Queue.unbounded<DeviceAgentClaimedLine>();
            mailboxes.set(agentId, mailbox);

            const worker = Effect.scoped(
              Effect.gen(function* () {
                const agentScope = yield* Effect.scope;

                for (;;) {
                  const claimed = yield* Queue.take(mailbox);
                  yield* delivered(agentId, claimed, agentScope).pipe(
                    Effect.ensuring(
                      Effect.sync(() => {
                        undelivered -= 1;
                      }),
                    ),
                  );
                }
              }),
            );

            yield* FiberMap.run(workers, agentId, worker);

            return mailbox;
          });

        const claimedLine = (id: string) =>
          Effect.gen(function* () {
            const token = claimTokens.get(id) ?? kernel.createId();
            claimTokens.set(id, token);
            const answer = yield* asked(client.claimLine(deviceId, id, token));

            if (answer !== undefined) claimTokens.delete(id);

            return answer;
          });

        const lineTaken = (id: string) =>
          Effect.uninterruptible(
            claiming.withPermit(
              Effect.gen(function* () {
                if (paused) return false;
                const answer = yield* claimedLine(id);

                if (answer === undefined) return false;

                if ("line" in answer) yield* handedOver(answer);

                return true;
              }),
            ),
          );

        const linesFollowed = Effect.forever(
          Effect.gen(function* () {
            if (paused) return yield* Effect.sleep(REREAD);

            for (const id of [...claimTokens.keys()]) {
              if (!(yield* lineTaken(id))) return yield* Effect.sleep(REREAD);
            }

            const lines = yield* asked(client.lines(deviceId));

            if (lines === undefined) return yield* Effect.sleep(REREAD);

            for (const line of lines) {
              if (!(yield* lineTaken(line.id))) return yield* Effect.sleep(REREAD);
            }
          }),
        );

        const answered = (request: DeviceAgentRequest) =>
          Effect.gen(function* () {
            if (paused) return;
            const claimed = yield* asked(client.claimRequest(deviceId, request.id));

            if (claimed === undefined || !("agentId" in claimed)) return;
            const layout = layoutIn(folder, claimed.agentId);

            const answer = yield* answeredLocalAgentRequest(
              layout,
              anchorsOf(folder),
              { env: shellVariables, gh: platform.clis.paths.gh },
              claimed,
            ).pipe(Effect.provideContext(services));

            yield* asked(client.answerRequest(deviceId, claimed.id, answer));
          });

        const requestsFollowed = Effect.forever(
          Effect.gen(function* () {
            if (paused) return yield* Effect.sleep(REREAD);
            const requests = yield* asked(client.requests(deviceId));

            if (requests === undefined) return yield* Effect.sleep(REREAD);

            for (const request of requests) yield* FiberSet.run(answering, answered(request));
          }),
        );

        const runningLaunches = () => new Set([...runners.values()].map((runner) => runner.lineId));

        const heardBeat = Effect.gen(function* () {
          const ran: ReadonlyMap<string, Runner> = new Map(runners);
          const knew: ReadonlySet<string> = new Set([...starting, ...runningLaunches()]);
          const answer = yield* beat;

          return answer === undefined
            ? undefined
            : ({ beat: answer, ran, knew } satisfies HeardBeat);
        });

        const reconciledBeat = (heard: HeardBeat | undefined) =>
          Effect.gen(function* () {
            if (heard === undefined) return;
            const open = new Set(heard.beat.openLaunches);

            for (const [agentId, runner] of heard.ran) {
              if (open.has(runner.lineId) || runners.get(agentId) !== runner) continue;
              report(
                "a local agent's runner was stopped, since the service no longer holds it here",
              );
              yield* FiberSet.run(stopping, ended(runner));
            }

            const unknown = [...open].filter((id) => !heard.knew.has(id));

            if (unknown.length === 0) return;
            yield* claiming.withPermit(
              Effect.forEach(
                unknown,
                (id) =>
                  starting.has(id) || runningLaunches().has(id) || claimTokens.has(id)
                    ? Effect.void
                    : settle(id),
                { discard: true },
              ),
            );
          });

        const idle = Effect.map(
          FiberSet.size(answering),
          (requests) =>
            runners.size === 0 && starting.size === 0 && undelivered === 0 && requests === 0,
        );

        const switchedWhileIdle = (update: LocalAgentsUpdate) =>
          Effect.gen(function* () {
            if (!(yield* idle)) return;

            const stopped = yield* claiming.withPermit(
              Effect.gen(function* () {
                if (claimTokens.size > 0 || !(yield* idle)) return false;
                paused = true;

                return true;
              }),
            );

            if (!stopped) return;

            if (!(yield* update.switched(beat))) paused = false;
          });

        const retiredWarm = claiming.withPermit(
          Effect.suspend(() =>
            claimTokens.size > 0 || undelivered > 0
              ? Effect.void
              : Effect.forEach(
                  [...runners.values()],
                  (runner) => Queue.offer(runner.stdin, RETIRE_LINE),
                  { discard: true },
                ),
          ),
        );

        const followedBeat = (heard: HeardBeat | undefined) =>
          Effect.gen(function* () {
            yield* reconciledBeat(heard);
            const { update } = dependencies;

            if (update === undefined || heard === undefined) return;
            yield* update.heard(heard.beat.release);

            if (!(yield* update.waiting)) return;
            yield* retiredWarm;
            yield* switchedWhileIdle(update);
          });

        yield* Effect.forkScoped(linesFollowed);
        yield* Effect.forkScoped(requestsFollowed);
        const latest = yield* Queue.sliding<HeardBeat | undefined>(1);
        const told = Effect.flatMap(timedBeat(heardBeat), (heard) => Queue.offer(latest, heard));
        const reconciling = Effect.forever(Effect.flatMap(Queue.take(latest), followedBeat));
        yield* Effect.raceFirst(presence(told), Effect.provideContext(reconciling, services));
      });

    const openTurn = (folder: string) =>
      Effect.gen(function* () {
        const { tools } = platform;

        const registered = (setup: DeviceSetupRegister, agyExecutable?: string) =>
          client.register(deviceId, {
            name: platform.deviceName,
            platform: platform.devicePlatform,
            arch: platform.deviceArch,
            ...platform.deviceMachine,
            home: folder,
            ...rootsOf(folder),
            claudeExecutable: tools.claude,
            codexExecutable: tools.codex,
            ...(tools.cursorSdk === undefined ? undefined : { cursorSdk: tools.cursorSdk }),
            ...(agyExecutable === undefined ? undefined : { agyExecutable }),
            capabilities: platform.deviceCapabilities,
            ...(platform.deviceVmsUnavailable === undefined
              ? undefined
              : { vmsUnavailable: platform.deviceVmsUnavailable }),
            ...setup,
          });

        if (!(yield* readyForOpening(registered))) return true;

        const shellAndAgy = Effect.flatMap(shellEnvironment, (variables) =>
          Effect.map(agyFoundOn(variables), (agy) => [variables, agy] as const),
        );

        const [[shellVariables, agyExecutable], gateway] = yield* Effect.all(
          [shellAndAgy, gatewayVariables],
          { concurrency: "unbounded" },
        );

        if (!(yield* asked(registered({}, agyExecutable)))) return false;
        yield* keptStatus(SETUP_STEP.READY);
        yield* Effect.scoped(follow(folder, shellVariables, gateway));

        return true;
      });

    const turn = Option.match(home, {
      onNone: () => Effect.never,
      onSome: (folder) => Effect.andThen(gateStands(true), openTurn(folder)),
    });

    const lifetime = Effect.gen(function* () {
      yield* Effect.forkScoped(
        Stream.runForEach(switchedOn, (on) => SubscriptionRef.set(gate, on)),
      );

      const guarded = Effect.catchDefect(Effect.provideContext(turn, services), () =>
        Effect.as(
          Effect.sync(() => report("the local agents' follow failed")),
          false,
        ),
      );

      yield* Effect.forkScoped(
        Effect.forever(Effect.repeat(guarded, { schedule: RETRY, until: (went) => went })),
      );
    });

    const methods: Composer["methods"] = {};

    return { methods, lifetime } satisfies Composer;
  });
}
