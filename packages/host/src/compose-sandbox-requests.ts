import path from "node:path";
import { zstdDecompressSync } from "node:zlib";
import type { HostedDeviceAgentClient } from "@repo/features";
import type { DeviceArch } from "@repo/features/device-agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  type ClaimedSandboxRequest,
  SANDBOX_FAILURE_CODE,
  SANDBOX_FILE_ENCODING,
  SANDBOX_IMAGE_REPOSITORY,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxFailureCode,
  type SandboxFile,
  type SandboxOutcome,
  type SandboxRequest,
  sandboxRequestSchema,
  type WaitingSandboxRequest,
} from "@repo/features/sandbox-request-wire";
import {
  Clock,
  Data,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FiberSet,
  Match,
  Option,
  Predicate,
  Schedule,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import type { Composer } from "./composer.js";
import type { GatewayDecider } from "./daemon/gateway-decider.js";
import { HOST_VM_REPORT, type HostVmGuard, hostVmsReported } from "./daemon/host-vm-report.js";
import {
  HOST_VM_DISK,
  HOST_VM_EGRESS_RULES,
  HOST_VM_GUEST_SUBNET,
  type HostVmsServe,
  hostVmEgressRulesKept,
  hostVmReachesGateways,
  SMOLVM_SERVE_STATE,
} from "./daemon/host-vms.js";
import { blankQcow2, SEED_DISK } from "./daemon/seed-disk.js";
import {
  cleanupVmPauseScratch,
  type DiskFreeBytes,
  diskFreeBytes,
  pauseRequiredBytes,
  pruneSmolvmImageSeeds,
  SMOLVM_DISK,
  sweepSmolvmScratch,
} from "./daemon/smolvm-disk.js";
import { Reporter } from "./effect/seams.js";
import {
  SMOLVM_ACTED,
  SMOLVM_BASE_DELETED,
  SMOLVM_EXEC_STATE,
  SMOLVM_MACHINE_STATE,
  SMOLVM_PUBLISHED,
  SMOLVM_RESUMED,
  SMOLVM_STREAM,
  type SmolvmActed,
  type SmolvmCreate,
  type SmolvmExec,
  type SmolvmExecAsk,
  type SmolvmExecSession,
  type SmolvmFailure,
  type SmolvmInterceptor,
  type SmolvmMachine,
  smolvmCreate,
  smolvmDelete,
  smolvmDeleteCacheBase,
  smolvmDrain,
  smolvmExec,
  smolvmExecSessionKill,
  smolvmExecSessionRead,
  smolvmExecSessionStart,
  smolvmExecSessionStdin,
  smolvmExecSessions,
  smolvmFileWrite,
  smolvmGaveUpPause,
  smolvmHostMemoryAvailableMb,
  smolvmMachine,
  smolvmNameTaken,
  smolvmPause,
  smolvmPublishCacheDisk,
  smolvmRefused,
  smolvmResume,
  smolvmStart,
  smolvmStop,
} from "./node/smolvm/smolvm-client.js";

const REREAD = Duration.seconds(2);

const ANSWER_RESENT = { TIMES: 3, EVERY: Duration.seconds(5) } as const;

const DELETE_RESENT = { TIMES: 3, EVERY: Duration.seconds(5) } as const;

const CREATE_DEADLINE = Duration.millis(SANDBOX_REQUEST_BOUNDS.CREATE_DEADLINE_MS);

const LEFTOVER_REREAD = Duration.seconds(5);

const FOLLOW = {
  WAIT_SECONDS: 30,
  RETRY: Duration.seconds(1),
  UNREAD_LIMIT: 60,
} as const;

const decodeOwnerIds = Schema.decodeUnknownOption(
  Schema.Tuple([Schema.NumberFromString, Schema.NumberFromString]),
);

const MS_PER_SECOND = 1000;

const VM_MEMORY_FLOOR_MIB = 1024;

const VM_SHARE_OF_HOST_MEMORY = 2;

const OWNER_IDS = ["set -eu", 'id -u "$1"', 'id -g "$1"'].join("\n");

const ROOT = "root";

const STEP_EXEC_SECONDS = 90;

const MAKE_USER = [
  "set -eu",
  'user="$1"',
  'group="$2"',
  "shift 2",
  'useradd -m -s /bin/bash "$user"',
  'usermod -aG "$group" "$user"',
  'home="$(getent passwd "$user" | cut -d: -f6)"',
  'if [ "$#" -gt 0 ]; then runuser -u "$user" -- mkdir -p -- "$@"; fi',
  'chmod 700 "$home"',
].join("\n");

const REASON = {
  UNANSWERED: { code: SANDBOX_FAILURE_CODE.SMOLVM_UNANSWERED, said: "smolvm did not answer" },
  UNREAD: {
    code: SANDBOX_FAILURE_CODE.ARGUMENTS_UNREAD,
    said: "the request's arguments did not read",
  },
  CREATE_DEADLINE: {
    code: SANDBOX_FAILURE_CODE.CREATE_DEADLINE,
    said: "the VM was not made within 30 minutes",
  },
  VANISHED: { code: SANDBOX_FAILURE_CODE.VM_VANISHED, said: "the VM was deleted before it booted" },
  NO_COMMAND: {
    code: SANDBOX_FAILURE_CODE.NO_COMMAND,
    said: "no command by this id runs in this VM",
  },
  ENDED: {
    code: SANDBOX_FAILURE_CODE.COMMAND_ENDED,
    said: "the command ended without an exit code",
  },
  OWNER_UNREAD: {
    code: SANDBOX_FAILURE_CODE.OWNER_UNREAD,
    said: "the owner's uid and gid did not read",
  },
  UNFOLLOWED: {
    code: SANDBOX_FAILURE_CODE.OUTPUT_UNFOLLOWED,
    said: "the command's output stopped reading",
  },
  VM_LEFT: { code: SANDBOX_FAILURE_CODE.VM_LEFT, said: "the VM stopped or was deleted" },
  UNDECODED: {
    code: SANDBOX_FAILURE_CODE.FILES_UNDECODED,
    said: "the files did not decompress within the request's 64 MiB",
  },
  STDIN_UNAPPLIED: {
    code: SANDBOX_FAILURE_CODE.STDIN_UNAPPLIED,
    said: "smolvm did not apply the write",
  },
  PAUSE_HELD: {
    code: SANDBOX_FAILURE_CODE.PAUSE_HELD,
    said: "smolvm kept the VM paused through every resume",
  },
  PAUSE_UNSETTLED: {
    code: SANDBOX_FAILURE_CODE.PAUSE_UNSETTLED,
    said: "the VM neither paused nor kept running after its pause failed",
  },
  EGRESS_UNRULED: {
    code: SANDBOX_FAILURE_CODE.EGRESS_UNRULED,
    said: "this VM was made before the local-network rules; delete it and send again",
  },
  PATH_DOTTED: {
    code: SANDBOX_FAILURE_CODE.PATH_DOTTED,
    said: "a file's path holds a . or .. segment",
  },
  SEED_IN_USE: {
    code: SANDBOX_FAILURE_CODE.SEED_IN_USE,
    said: "a VM on this Mac still reads the seed",
  },
  SEED_UNWRITTEN: {
    code: SANDBOX_FAILURE_CODE.SEED_UNWRITTEN,
    said: "the seed's empty base was not written",
  },
  DISK_LOW: {
    code: SANDBOX_FAILURE_CODE.SEED_UNWRITTEN,
    said: "free disk space is too low to publish the seed",
  },
} as const;

const DOT_SEGMENTS: ReadonlySet<string> = new Set([".", ".."]);

const RESUME_HELD = {
  TRIES: 3,
  EVERY: Duration.seconds(2),
} as const;

const decodeRequest = Schema.decodeUnknownOption(sandboxRequestSchema);

type SandboxRequestsClient = Pick<
  HostedDeviceAgentClient,
  "sandboxRequests" | "claimSandboxRequest" | "answerSandboxRequest"
>;

interface SandboxReporting {
  readonly client: Pick<HostedDeviceAgentClient, "reportSandboxes">;
  readonly unknownFile: string;
}

interface HostCapacity {
  readonly cpus: number;
  readonly memoryMib: number;
}

interface SandboxRequestsDependencies {
  readonly deviceId: string;
  readonly client: SandboxRequestsClient;
  readonly socket: string;
  readonly decider: GatewayDecider;
  readonly seeds: string;
  readonly machines?: string | undefined;
  readonly diskFreeBytes?: DiskFreeBytes | undefined;
  readonly arch: DeviceArch;
  readonly capacity: HostCapacity;
  readonly serve: Stream.Stream<HostVmsServe>;
  readonly switchedOn: Stream.Stream<boolean>;
  readonly reporting?: SandboxReporting | undefined;
}

type RequestOf<Kind extends SandboxRequest["kind"]> = Extract<
  SandboxRequest,
  { readonly kind: Kind }
>;

type VmRequest = RequestOf<
  | typeof SANDBOX_REQUEST_KIND.CREATE
  | typeof SANDBOX_REQUEST_KIND.START
  | typeof SANDBOX_REQUEST_KIND.STOP
  | typeof SANDBOX_REQUEST_KIND.PAUSE
  | typeof SANDBOX_REQUEST_KIND.RESUME
  | typeof SANDBOX_REQUEST_KIND.GET
  | typeof SANDBOX_REQUEST_KIND.DELETE
  | typeof SANDBOX_REQUEST_KIND.PUBLISH_SEED
  | typeof SANDBOX_REQUEST_KIND.DELETE_SEED
>;

type VmArgs<K extends VmRequest["kind"]> = Extract<VmRequest, { readonly kind: K }>["args"];

type CommandRequest = RequestOf<
  | typeof SANDBOX_REQUEST_KIND.RUN
  | typeof SANDBOX_REQUEST_KIND.START_COMMAND
  | typeof SANDBOX_REQUEST_KIND.WRITE_STDIN
  | typeof SANDBOX_REQUEST_KIND.COMMAND_EXIT
  | typeof SANDBOX_REQUEST_KIND.STDERR_TAIL
  | typeof SANDBOX_REQUEST_KIND.KILL
  | typeof SANDBOX_REQUEST_KIND.WRITE_FILES
>;

type AnsweredRequest = VmRequest | CommandRequest;

const VM_KIND_LIST: readonly VmRequest["kind"][] = [
  SANDBOX_REQUEST_KIND.CREATE,
  SANDBOX_REQUEST_KIND.START,
  SANDBOX_REQUEST_KIND.STOP,
  SANDBOX_REQUEST_KIND.PAUSE,
  SANDBOX_REQUEST_KIND.RESUME,
  SANDBOX_REQUEST_KIND.GET,
  SANDBOX_REQUEST_KIND.DELETE,
  SANDBOX_REQUEST_KIND.PUBLISH_SEED,
  SANDBOX_REQUEST_KIND.DELETE_SEED,
];

const COMMAND_KIND_LIST: readonly CommandRequest["kind"][] = [
  SANDBOX_REQUEST_KIND.RUN,
  SANDBOX_REQUEST_KIND.START_COMMAND,
  SANDBOX_REQUEST_KIND.WRITE_STDIN,
  SANDBOX_REQUEST_KIND.COMMAND_EXIT,
  SANDBOX_REQUEST_KIND.STDERR_TAIL,
  SANDBOX_REQUEST_KIND.KILL,
  SANDBOX_REQUEST_KIND.WRITE_FILES,
];

const VM_KINDS: ReadonlySet<string> = new Set(VM_KIND_LIST);

const ANSWERED_KINDS: ReadonlySet<string> = new Set([...VM_KIND_LIST, ...COMMAND_KIND_LIST]);

const LANED_KINDS: ReadonlySet<string> = new Set(VM_KIND_LIST);

interface Reason {
  readonly code: SandboxFailureCode;
  readonly said: string;
}

type CommandEnd = { readonly exitCode: number } | { readonly reason: Reason };

interface StdinFrame {
  readonly writeId: string;
  readonly seq: number;
  readonly data: Uint8Array;
}

interface CommandStdin {
  readonly one: Semaphore.Semaphore;
  readonly written: Set<string>;
  applied: number | undefined;
  unsettled: StdinFrame | undefined;
}

interface FollowedCommand {
  readonly ended: Deferred.Deferred<CommandEnd>;
  readonly read: Deferred.Deferred<void, VmStepFailed>;
  readonly stdin: CommandStdin;
  stale: boolean;
  stderr: Buffer;
  fiber: Fiber.Fiber<void> | undefined;
}

interface CommandFollowing {
  readonly followed: (name: string, commandId: string) => Effect.Effect<FollowedCommand>;
  readonly forgotten: (name: string) => Effect.Effect<void>;
  readonly forgottenCommands: (name: string, commandIds: readonly string[]) => Effect.Effect<void>;
}

const failed = (reason: Reason): SandboxOutcome => ({
  outcome: SANDBOX_OUTCOME.FAILED,
  code: reason.code,
  reason: reason.said.slice(0, SANDBOX_REQUEST_BOUNDS.REASON_CHARS),
});

const UNSUPPORTED: SandboxOutcome = { outcome: SANDBOX_OUTCOME.UNSUPPORTED };

const MISSING: SandboxOutcome = { outcome: SANDBOX_OUTCOME.MISSING };

const sessionOf = (machine: SmolvmMachine) =>
  Predicate.isNullish(machine.runtime) ? {} : { session: String(machine.runtime.startTime) };

const isRunning = (machine: SmolvmMachine) => machine.state === SMOLVM_MACHINE_STATE.RUNNING;

const isPaused = (machine: SmolvmMachine) => machine.state === SMOLVM_MACHINE_STATE.PAUSED;

const isPausing = (machine: SmolvmMachine) => machine.state === SMOLVM_MACHINE_STATE.PAUSING;

const isPausedOrPausing = (machine: SmolvmMachine) => isPaused(machine) || isPausing(machine);

const fittedToHost = (
  ask: { readonly vcpus: number; readonly memoryMib: number },
  capacity: HostCapacity,
  hostMemoryAvailableMib: number | undefined,
) => {
  const memoryCeiling = Math.min(
    Math.floor(capacity.memoryMib / VM_SHARE_OF_HOST_MEMORY),
    hostMemoryAvailableMib ?? Number.POSITIVE_INFINITY,
  );

  return {
    cpus: Math.max(1, Math.min(ask.vcpus, capacity.cpus)),
    memoryMb: Math.min(ask.memoryMib, Math.max(VM_MEMORY_FLOOR_MIB, memoryCeiling)),
  };
};

const runsUnruled = (machine: SmolvmMachine) =>
  isRunning(machine) && !hostVmEgressRulesKept(machine);

const vmStateOf = (machine: SmolvmMachine) => {
  if (isRunning(machine)) return SANDBOX_VM_STATE.RUNNING;

  return isPausedOrPausing(machine) ? SANDBOX_VM_STATE.PAUSED : SANDBOX_VM_STATE.STOPPED;
};

interface Woken {
  readonly machine: SmolvmMachine;
  readonly restarted: boolean;
}

class VmStepFailed extends Data.TaggedError("VmStepFailed")<{ readonly reason: Reason }> {}

class VmMissing extends Data.TaggedError("VmMissing") {}

const egressRuled = (machine: SmolvmMachine) =>
  hostVmEgressRulesKept(machine)
    ? Effect.succeed(machine)
    : Effect.fail(new VmStepFailed({ reason: REASON.EGRESS_UNRULED }));

class AnswerUnsaved extends Data.TaggedError("AnswerUnsaved")<{}> {}

class CreateUnanswered extends Data.TaggedError("CreateUnanswered")<{}> {}

type AnswerFailure = SmolvmFailure | VmStepFailed;

interface Answered {
  readonly outcome: SandboxOutcome;
  readonly settled: Effect.Effect<void, never, Reporter | HttpClient.HttpClient>;
}

const settledNow = (outcome: SandboxOutcome): Answered => ({ outcome, settled: Effect.void });

const reasonOf = Match.type<SmolvmFailure | VmStepFailed>().pipe(
  Match.tagsExhaustive({
    SmolvmRefused: (refused): Reason => ({
      code: SANDBOX_FAILURE_CODE.SMOLVM_REFUSED,
      said: refused.error,
    }),
    SmolvmUnanswered: () => REASON.UNANSWERED,
    VmStepFailed: (step) => step.reason,
  }),
);

const isVmRequest = (request: AnsweredRequest): request is VmRequest => VM_KINDS.has(request.kind);

const isAnswered = (request: SandboxRequest): request is AnsweredRequest =>
  ANSWERED_KINDS.has(request.kind);

const head = (text: string) => text.slice(0, SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS);

const tail = (text: string) => text.slice(-SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS);

const keptTail = (kept: Buffer, more: Buffer) => {
  const joined = Buffer.concat([kept, more]);

  return joined.subarray(Math.max(0, joined.length - SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS));
};

const endOf = (session: SmolvmExecSession): CommandEnd => {
  const exitCode = session.exitCode ?? undefined;

  if (exitCode !== undefined) return { exitCode };

  return {
    reason: Predicate.isNullish(session.error)
      ? REASON.ENDED
      : { code: SANDBOX_FAILURE_CODE.COMMAND_FAILED, said: session.error },
  };
};

const commandFollowing = (socket: string, followers: FiberSet.FiberSet) => {
  const commands = new Map<string, Map<string, FollowedCommand>>();

  const endedWith = (command: FollowedCommand, end: CommandEnd) =>
    Effect.andThen(
      Deferred.succeed(command.ended, end),
      "exitCode" in end
        ? Deferred.succeed(command.read, undefined)
        : Deferred.fail(command.read, new VmStepFailed({ reason: end.reason })),
    );

  const follow = (name: string, commandId: string, command: FollowedCommand) => {
    const readFrom = (after: number, unread: number): Effect.Effect<void> =>
      smolvmExecSessionRead(socket, name, commandId, {
        after,
        waitSeconds: FOLLOW.WAIT_SECONDS,
      }).pipe(
        Effect.matchEffect({
          onFailure: () => {
            if (unread < FOLLOW.UNREAD_LIMIT) {
              return Effect.andThen(Effect.sleep(FOLLOW.RETRY), readFrom(after, unread + 1));
            }

            command.stale = true;

            return endedWith(command, { reason: REASON.UNFOLLOWED });
          },
          onSuccess: (session) => {
            if (session === undefined) {
              command.stale = true;

              return endedWith(command, { reason: REASON.NO_COMMAND });
            }

            for (const chunk of session.output) {
              if (chunk.stream !== SMOLVM_STREAM.STDERR) continue;
              command.stderr = keptTail(command.stderr, Buffer.from(chunk.data, "base64"));
            }

            return Effect.andThen(
              Deferred.succeed(command.read, undefined),
              session.done ? endedWith(command, endOf(session)) : readFrom(session.next, 0),
            );
          },
        }),
      );

    return Effect.asVoid(readFrom(0, 0));
  };

  const followed = (name: string, commandId: string) =>
    Effect.gen(function* () {
      const inVm = commands.get(name) ?? new Map<string, FollowedCommand>();
      commands.set(name, inVm);
      const standing = inVm.get(commandId);

      if (standing !== undefined && !standing.stale) return standing;

      const command: FollowedCommand = {
        ended: Deferred.makeUnsafe<CommandEnd>(),
        read: Deferred.makeUnsafe<void, VmStepFailed>(),
        stdin: standing?.stdin ?? {
          one: Semaphore.makeUnsafe(1),
          written: new Set(),
          applied: undefined,
          unsettled: undefined,
        },
        stale: false,
        stderr: Buffer.alloc(0),
        fiber: undefined,
      };

      inVm.set(commandId, command);
      command.fiber = yield* FiberSet.run(followers, follow(name, commandId, command));

      return command;
    });

  const left = (gone: readonly FollowedCommand[]) => {
    const fibers = gone.flatMap((command) => (command.fiber === undefined ? [] : [command.fiber]));

    return Effect.andThen(
      Fiber.interruptAll(fibers),
      Effect.forEach(gone, (command) => endedWith(command, { reason: REASON.VM_LEFT }), {
        discard: true,
      }),
    );
  };

  const forgotten = (name: string) =>
    Effect.suspend(() => {
      const inVm = [...(commands.get(name)?.values() ?? [])];
      commands.delete(name);

      return left(inVm);
    });

  const forgottenCommands = (name: string, commandIds: readonly string[]) =>
    Effect.suspend(() => {
      const inVm = commands.get(name);

      const gone = commandIds.flatMap((commandId) => {
        const command = inVm?.get(commandId);

        inVm?.delete(commandId);

        return command === undefined ? [] : [command];
      });

      return left(gone);
    });

  return { followed, forgotten, forgottenCommands } satisfies CommandFollowing;
};

const commandAnswers = (socket: string, decider: GatewayDecider, following: CommandFollowing) => {
  const ownerIds = (name: string, owner: string) =>
    Effect.flatMap(
      smolvmExec(socket, name, {
        command: ["sh", "-c", OWNER_IDS, "sh", owner],
        user: ROOT,
        timeoutSeconds: STEP_EXEC_SECONDS,
      }),
      (exec) => {
        const ids = Option.getOrUndefined(decodeOwnerIds(exec.stdout.trim().split("\n")));

        return exec.exitCode === 0 && ids !== undefined
          ? Effect.succeed({ uid: ids[0], gid: ids[1] })
          : Effect.fail(new VmStepFailed({ reason: REASON.OWNER_UNREAD }));
      },
    );

  const contentsOf = (file: SandboxFile, budget: number) =>
    Effect.flatMap(
      Effect.try({
        try: () =>
          file.encoding === SANDBOX_FILE_ENCODING.ZSTD
            ? zstdDecompressSync(file.contents, { maxOutputLength: Math.max(1, budget) })
            : file.contents,
        catch: () => new VmStepFailed({ reason: REASON.UNDECODED }),
      }),
      (contents) =>
        contents.length > budget
          ? Effect.fail(new VmStepFailed({ reason: REASON.UNDECODED }))
          : Effect.succeed(contents),
    );

  const stdinWritten = (
    name: string,
    args: RequestOf<typeof SANDBOX_REQUEST_KIND.WRITE_STDIN>["args"],
  ) =>
    Effect.flatMap(following.followed(name, args.commandId), ({ stdin }) =>
      Semaphore.withPermit(
        stdin.one,
        Effect.gen(function* () {
          if (stdin.written.has(args.writeId)) return;

          const frame = (seq: number, data: Uint8Array) =>
            smolvmExecSessionStdin(socket, name, args.commandId, { seq, data });

          const sent = Effect.fnUntraced(function* (write: StdinFrame) {
            stdin.unsettled = write;

            const now = yield* Effect.tapError(frame(write.seq, write.data), (failure) =>
              Effect.sync(() => {
                if (smolvmRefused(failure)) stdin.unsettled = undefined;
              }),
            );

            stdin.applied = now;

            if (now < write.seq) return yield* new VmStepFailed({ reason: REASON.STDIN_UNAPPLIED });
            stdin.unsettled = undefined;
            stdin.written.add(write.writeId);
          });

          const unsettled = stdin.unsettled;

          if (unsettled !== undefined) yield* sent(unsettled);

          if (unsettled?.writeId === args.writeId) return;
          const applied = stdin.applied ?? (yield* frame(0, new Uint8Array()));
          yield* sent({ writeId: args.writeId, seq: applied + 1, data: args.data });
        }),
      ),
    );

  const filesWritten = Effect.fnUntraced(function* (
    name: string,
    request: RequestOf<typeof SANDBOX_REQUEST_KIND.WRITE_FILES>,
  ) {
    const owners = new Map<string, { readonly uid: number; readonly gid: number }>();
    const decoded: { readonly file: SandboxFile; readonly contents: Uint8Array }[] = [];
    let budget = SANDBOX_REQUEST_BOUNDS.MAX_FILES_DECODED_BYTES;

    for (const file of request.args.files) {
      if (file.path.split("/").some((segment) => DOT_SEGMENTS.has(segment))) {
        return yield* new VmStepFailed({ reason: REASON.PATH_DOTTED });
      }

      const contents = yield* contentsOf(file, budget);
      budget -= contents.length;
      decoded.push({ file, contents });
    }

    for (const { file } of decoded) {
      if (!owners.has(file.owner)) owners.set(file.owner, yield* ownerIds(name, file.owner));
    }

    for (const { file, contents } of decoded) {
      const ids = owners.get(file.owner);

      if (ids === undefined) return yield* new VmStepFailed({ reason: REASON.OWNER_UNREAD });
      yield* smolvmFileWrite(socket, name, { ...file, ...ids, contents });
    }
  });

  const done = (
    answer: Extract<SandboxOutcome, { outcome: "done" }>["answer"],
  ): SandboxOutcome => ({
    outcome: SANDBOX_OUTCOME.DONE,
    answer,
  });

  return (name: string, request: CommandRequest) => {
    switch (request.kind) {
      case SANDBOX_REQUEST_KIND.RUN: {
        const { args } = request;

        return Effect.map(
          Effect.flatMap(decider.envFor(name, args.env), (env) =>
            smolvmExec(socket, name, {
              command: args.command,
              user: args.user,
              env,
              cwd: args.cwd,
              timeoutSeconds: Math.ceil(args.timeoutMs / MS_PER_SECOND),
            }),
          ),
          (exec) =>
            done({
              kind: SANDBOX_REQUEST_KIND.RUN,
              exitCode: exec.exitCode,
              stdout: head(exec.stdout),
              stderr: tail(exec.stderr),
            }),
        );
      }

      case SANDBOX_REQUEST_KIND.START_COMMAND: {
        const { args } = request;

        return Effect.flatMap(decider.envFor(name, args.env), (env) =>
          smolvmExecSessionStart(socket, name, {
            execId: args.commandId,
            command: args.command,
            user: args.user,
            env,
            cwd: args.cwd,
          }),
        ).pipe(
          Effect.andThen(following.followed(name, args.commandId)),
          Effect.as(done({ kind: SANDBOX_REQUEST_KIND.START_COMMAND })),
        );
      }

      case SANDBOX_REQUEST_KIND.WRITE_STDIN:
        return Effect.as(
          stdinWritten(name, request.args),
          done({ kind: SANDBOX_REQUEST_KIND.WRITE_STDIN }),
        );
      case SANDBOX_REQUEST_KIND.COMMAND_EXIT: {
        const { args } = request;

        return following.followed(name, args.commandId).pipe(
          Effect.flatMap((command) =>
            Effect.timeoutOption(Deferred.await(command.ended), Duration.millis(args.waitMs)),
          ),
          Effect.flatMap((ended) => {
            if (Option.isNone(ended)) {
              return Effect.succeed(
                done({ kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT, exitCode: null }),
              );
            }

            const end = ended.value;

            return "exitCode" in end
              ? Effect.succeed(
                  done({ kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT, exitCode: end.exitCode }),
                )
              : Effect.fail(new VmStepFailed({ reason: end.reason }));
          }),
        );
      }

      case SANDBOX_REQUEST_KIND.STDERR_TAIL: {
        const { args } = request;

        return Effect.map(
          Effect.tap(following.followed(name, args.commandId), (command) =>
            Deferred.await(command.read),
          ),
          (command) =>
            done({
              kind: SANDBOX_REQUEST_KIND.STDERR_TAIL,
              stderr: tail(
                command.stderr
                  .subarray(Math.max(0, command.stderr.length - args.maxBytes))
                  .toString("utf8"),
              ),
            }),
        );
      }

      case SANDBOX_REQUEST_KIND.KILL:
        return Effect.as(
          smolvmExecSessionKill(socket, name, request.args.commandId),
          done({ kind: SANDBOX_REQUEST_KIND.KILL }),
        );
      case SANDBOX_REQUEST_KIND.WRITE_FILES:
        return Effect.as(
          filesWritten(name, request),
          done({ kind: SANDBOX_REQUEST_KIND.WRITE_FILES }),
        );
    }
  };
};

interface SeedFiles {
  readonly stands: (base: string) => Effect.Effect<boolean>;
  readonly emptyWritten: Effect.Effect<void, VmStepFailed>;
}

interface DiskGuard {
  readonly availableForPause: () => Effect.Effect<number | undefined>;
  readonly availableForSeed: () => Effect.Effect<number | undefined>;
  readonly cleanVmPause: (name: string, includeStaging: boolean) => Effect.Effect<void>;
  readonly sweep: (pausingVms: ReadonlySet<string>) => Effect.Effect<void>;
}

const seedFilesIn = (fileSystem: FileSystem.FileSystem, folder: string): SeedFiles => {
  const empty = path.join(folder, SEED_DISK.EMPTY_BASE);
  const partial = `${empty}.partial`;

  return {
    stands: (base) =>
      fileSystem.exists(path.join(folder, base)).pipe(Effect.orElseSucceed(() => false)),
    emptyWritten: fileSystem.writeFile(partial, blankQcow2(SEED_DISK.VIRTUAL_BYTES)).pipe(
      Effect.andThen(fileSystem.rename(partial, empty)),
      Effect.mapError(() => new VmStepFailed({ reason: REASON.SEED_UNWRITTEN })),
    ),
  };
};

const vmAnswers = (
  socket: string,
  decider: GatewayDecider,
  arch: DeviceArch,
  capacity: HostCapacity,
  following: CommandFollowing,
  seeds: SeedFiles,
  disk: DiskGuard | undefined,
) => {
  const seedLock = Semaphore.makeUnsafe(1);
  const activePauses = new Set<string>();

  const ran = (name: string, step: string, ask: SmolvmExecAsk) =>
    Effect.flatMap(smolvmExec(socket, name, ask), (exec: SmolvmExec) =>
      exec.exitCode === 0
        ? Effect.succeed(exec.stdout)
        : Effect.fail(
            new VmStepFailed({
              reason: {
                code: SANDBOX_FAILURE_CODE.STEP_EXITED,
                said: `${step} exited ${exec.exitCode}: ${exec.stderr.trim()}`,
              },
            }),
          ),
    );

  const madeUser = Effect.fnUntraced(function* (
    name: string,
    user: string,
    homeFolders: readonly string[],
  ) {
    const group = (yield* ran(name, "reading the default user's group", {
      command: ["id", "-gn"],
      timeoutSeconds: STEP_EXEC_SECONDS,
    })).trim();

    yield* ran(name, `making the user ${user}`, {
      command: ["sh", "-c", MAKE_USER, "sh", user, group, ...homeFolders],
      user: ROOT,
      timeoutSeconds: STEP_EXEC_SECONDS,
    });
  });

  const standing = (name: string) =>
    Effect.flatMap(smolvmMachine(socket, name), (machine) =>
      machine === undefined ? Effect.fail(new VmMissing()) : Effect.succeed(machine),
    );

  const deletedAfterFailure = (name: string) =>
    smolvmDelete(socket, name).pipe(
      Effect.retry({ times: DELETE_RESENT.TIMES, schedule: Schedule.spaced(DELETE_RESENT.EVERY) }),
      Effect.catch(() =>
        Effect.flatMap(Reporter, ({ report }) =>
          Effect.sync(() => report("a VM whose create failed was not deleted")),
        ),
      ),
      Effect.andThen(decider.forget(name)),
    );

  const stood = (acted: SmolvmActed) =>
    acted === SMOLVM_ACTED.MISSING ? Effect.fail(new VmMissing()) : Effect.void;

  const stoppedNow = (name: string) => Effect.flatMap(smolvmStop(socket, name), stood);

  const interceptorOf = (name: string, machine: SmolvmMachine) =>
    hostVmReachesGateways(machine) ? decider.interceptorFor(name) : Effect.undefined;

  const startedNow = (name: string, interceptor: SmolvmInterceptor | undefined) =>
    Effect.flatMap(smolvmStart(socket, name, interceptor), (machine) =>
      machine === undefined ? Effect.fail(new VmMissing()) : Effect.succeed(machine),
    );

  const leftoverDeleted = (name: string) =>
    Effect.flatMap(smolvmMachine(socket, name), (machine) =>
      machine === undefined ? Effect.void : smolvmDelete(socket, name),
    ).pipe(Effect.ignore);

  const madeUnderFreeName = (create: SmolvmCreate) =>
    smolvmCreate(socket, create).pipe(
      Effect.tapError((failure) =>
        smolvmNameTaken(failure) ? leftoverDeleted(create.name) : Effect.void,
      ),
      Effect.retry({
        while: smolvmNameTaken,
        schedule: Schedule.spaced(LEFTOVER_REREAD).pipe(
          Schedule.upTo({ duration: CREATE_DEADLINE }),
        ),
      }),
    );

  const hostMemoryAvailableMib = smolvmHostMemoryAvailableMb(socket).pipe(
    Effect.orElseSucceed(() => undefined),
  );

  const emptyReady = seedLock.withPermits(1)(
    Effect.flatMap(seeds.stands(SEED_DISK.EMPTY_BASE), (stands) =>
      stands ? Effect.void : seeds.emptyWritten,
    ),
  );

  const seedReady = (
    args: VmArgs<typeof SANDBOX_REQUEST_KIND.CREATE>,
  ): Effect.Effect<void, AnswerFailure | VmMissing, Reporter> => {
    const seed = args.seed;

    if (seed === undefined) return Effect.void;

    if (seed.base === SEED_DISK.EMPTY_BASE) return emptyReady;

    return Effect.flatMap(seeds.stands(seed.base), (stands) =>
      stands ? Effect.void : Effect.fail(new VmMissing()),
    );
  };

  const made = (name: string, args: VmArgs<typeof SANDBOX_REQUEST_KIND.CREATE>) =>
    Effect.flatMap(hostMemoryAvailableMib, (available) =>
      madeUnderFreeName({
        name,
        image: `${SANDBOX_IMAGE_REPOSITORY}@${args.image}`,
        ...fittedToHost(args, capacity, available),
        network: true,
        env: args.env ?? {},
        egressRules: HOST_VM_EGRESS_RULES,
        storageGb: HOST_VM_DISK.STORAGE_GB,
        overlayGb: HOST_VM_DISK.OVERLAY_GB,
        diskVolumes: HOST_VM_DISK.VOLUMES,
        guestSubnet: HOST_VM_GUEST_SUBNET,
        ...(args.seed === undefined
          ? undefined
          : { cacheDisk: { base: args.seed.base, mountPath: args.seed.mountPath, slot: false } }),
      }),
    ).pipe(
      Effect.tapError((failure) =>
        Predicate.isTagged(failure, "SmolvmRefused") && !smolvmNameTaken(failure)
          ? deletedAfterFailure(name)
          : Effect.void,
      ),
      Effect.catchTag("SmolvmUnanswered", () => Effect.fail(new CreateUnanswered())),
      Effect.andThen(
        Effect.flatMap(decider.interceptorFor(name), (interceptor) =>
          startedNow(name, interceptor),
        ).pipe(
          Effect.catchTag("VmMissing", () =>
            Effect.fail(new VmStepFailed({ reason: REASON.VANISHED })),
          ),
          Effect.tap(() => madeUser(name, args.user, args.homeFolders)),
          Effect.onError(() => deletedAfterFailure(name)),
        ),
      ),
      Effect.map(
        (machine): SandboxOutcome => ({
          outcome: SANDBOX_OUTCOME.DONE,
          answer: { kind: SANDBOX_REQUEST_KIND.CREATE, arch, ...sessionOf(machine) },
        }),
      ),
      Effect.catchIf(
        (failure) =>
          args.seed !== undefined &&
          Predicate.isTagged(failure, "SmolvmRefused") &&
          !smolvmNameTaken(failure),
        () => Effect.succeed(MISSING),
      ),
    );

  const standingSeen = (name: string) =>
    smolvmMachine(socket, name).pipe(
      Effect.map((machine) => machine !== undefined),
      Effect.orElseSucceed(() => false),
      Effect.repeat({ until: (stands) => stands, schedule: Schedule.spaced(LEFTOVER_REREAD) }),
    );

  const unansweredCreate = (name: string, claimedAt: number): Answered => ({
    outcome: failed(REASON.UNANSWERED),
    settled: Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const deadline = claimedAt + SANDBOX_REQUEST_BOUNDS.CREATE_DEADLINE_MS;

      const stood = yield* Effect.timeoutOption(
        standingSeen(name),
        Duration.millis(deadline - now),
      );

      if (Option.isSome(stood)) yield* deletedAfterFailure(name);
    }),
  });

  const created = Effect.fnUntraced(function* (
    name: string,
    args: VmArgs<typeof SANDBOX_REQUEST_KIND.CREATE>,
  ): Effect.fn.Return<Answered, AnswerFailure, Reporter | HttpClient.HttpClient> {
    if (args.source !== undefined || args.branchable) return settledNow(UNSUPPORTED);
    const claimedAt = yield* Clock.currentTimeMillis;

    const seeded = yield* seedReady(args).pipe(
      Effect.as(true),
      Effect.catchTag("VmMissing", () => Effect.succeed(false)),
    );

    if (!seeded) return settledNow(MISSING);
    const making = yield* Effect.forkChild(made(name, args));

    const joined = Fiber.join(making).pipe(
      Effect.map(settledNow),
      Effect.catchTag("CreateUnanswered", () => Effect.succeed(unansweredCreate(name, claimedAt))),
    );

    const inTime = yield* Effect.timeoutOption(joined, CREATE_DEADLINE);

    if (Option.isSome(inTime)) return inTime.value;

    return {
      outcome: failed(REASON.CREATE_DEADLINE),
      settled: Effect.flatMap(Fiber.await(making), (exit) =>
        Exit.isSuccess(exit) ? deletedAfterFailure(name) : Effect.void,
      ),
    };
  });

  const unendedExecsOf = (name: string) =>
    Effect.map(smolvmExecSessions(socket, name), (execs) =>
      execs.filter((exec) => exec.state !== SMOLVM_EXEC_STATE.EXITED).map((exec) => exec.execId),
    );

  const execsEnded = (name: string, execIds: readonly string[]) =>
    Effect.forEach(execIds, (execId) => smolvmExecSessionKill(socket, name, execId), {
      discard: true,
    }).pipe(Effect.andThen(following.forgottenCommands(name, execIds)));

  const startedFromStopped = (name: string, interceptor: SmolvmInterceptor | undefined) =>
    following.forgotten(name).pipe(
      Effect.andThen(startedNow(name, interceptor)),
      Effect.map((started): Woken => ({ machine: started, restarted: true })),
    );

  const startedAfresh = (name: string, machine: SmolvmMachine) =>
    (isPaused(machine) || isRunning(machine) ? stoppedNow(name) : Effect.void).pipe(
      Effect.andThen(interceptorOf(name, machine)),
      Effect.flatMap((interceptor) => startedFromStopped(name, interceptor)),
    );

  const resumedClean = (name: string, leftAcrossPause: readonly string[], machine: SmolvmMachine) =>
    execsEnded(name, leftAcrossPause).pipe(
      Effect.as<Woken>({ machine, restarted: false }),
      Effect.catch(() => startedAfresh(name, machine)),
    );

  const resumedNatively = (name: string, paused: SmolvmMachine) =>
    Effect.flatMap(
      Effect.all([unendedExecsOf(name), interceptorOf(name, paused)]),
      ([leftAcrossPause, interceptor]) => {
        const resumedWithin = (tries: number): Effect.Effect<Woken, AnswerFailure | VmMissing> =>
          Effect.flatMap(smolvmResume(socket, name, interceptor), (resumed) => {
            if (resumed.kind === SMOLVM_RESUMED.RESUMED) {
              return resumedClean(name, leftAcrossPause, resumed.machine);
            }

            if (resumed.kind === SMOLVM_RESUMED.MISSING) return Effect.fail(new VmMissing());

            return Effect.flatMap(smolvmGaveUpPause(socket, name), (gaveUp) =>
              gaveUp ? startedFromStopped(name, interceptor) : settledAfterConflict(tries),
            );
          });

        const settledAfterConflict = (tries: number) =>
          Effect.flatMap(standing(name), (now): Effect.Effect<Woken, AnswerFailure | VmMissing> => {
            if (isRunning(now)) return resumedClean(name, leftAcrossPause, now);

            if (!isPausedOrPausing(now)) return startedAfresh(name, now);

            return tries > 1
              ? Effect.andThen(Effect.sleep(RESUME_HELD.EVERY), resumedWithin(tries - 1))
              : Effect.fail(new VmStepFailed({ reason: REASON.PAUSE_HELD }));
          });

        return resumedWithin(RESUME_HELD.TRIES);
      },
    );

  const woken = (name: string) =>
    Effect.flatMap(
      Effect.flatMap(standing(name), egressRuled),
      (machine): Effect.Effect<Woken, AnswerFailure | VmMissing> => {
        if (isRunning(machine)) return Effect.succeed({ machine, restarted: false });

        return isPausedOrPausing(machine)
          ? resumedNatively(name, machine)
          : startedAfresh(name, machine);
      },
    );

  const started = (name: string) =>
    Effect.map(
      woken(name),
      ({ machine }): SandboxOutcome => ({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.START, ...sessionOf(machine) },
      }),
    );

  const resumed = (name: string) =>
    Effect.map(
      woken(name),
      ({ machine, restarted }): SandboxOutcome => ({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.RESUME, restarted, ...sessionOf(machine) },
      }),
    );

  const putAwayAfterFailedPause = (name: string) =>
    Effect.flatMap(standing(name), (now): Effect.Effect<void, AnswerFailure | VmMissing> => {
      if (isRunning(now)) return stoppedNow(name);

      return isPaused(now) || now.state === SMOLVM_MACHINE_STATE.STOPPED
        ? Effect.void
        : Effect.fail(new VmStepFailed({ reason: REASON.PAUSE_UNSETTLED }));
    });

  const pauseBlockedByDisk = (name: string, memoryMb: number | undefined) =>
    disk === undefined
      ? Effect.succeed(false)
      : Effect.gen(function* () {
          const available = yield* disk.availableForPause();
          const required = pauseRequiredBytes(memoryMb);

          if (available === undefined || available >= required) return false;
          const { report } = yield* Reporter;

          report(
            `${PRODUCT_NAME} host: skipped pausing VM ${name} because free disk space is low; stopping it instead.`,
            { reason: `${available} bytes free, ${required} bytes required` },
          );

          return true;
        });

  const pauseExecuted = (name: string, machine: SmolvmMachine) =>
    Effect.gen(function* () {
      if (isRunning(machine) && (yield* pauseBlockedByDisk(name, machine.memoryMb))) {
        yield* stoppedNow(name);

        if (disk !== undefined) yield* disk.sweep(activePauses);

        return;
      }

      activePauses.add(name);

      yield* smolvmPause(socket, name).pipe(
        Effect.ensuring(Effect.sync(() => activePauses.delete(name))),
        Effect.matchEffect({
          onFailure: () =>
            putAwayAfterFailedPause(name).pipe(
              Effect.tap(() =>
                disk === undefined ? Effect.void : disk.cleanVmPause(name, activePauses.size === 0),
              ),
            ),
          onSuccess: stood,
        }),
      );
    });

  const paused = (name: string) =>
    standing(name).pipe(
      Effect.flatMap((machine) =>
        isRunning(machine) || isPausing(machine) ? pauseExecuted(name, machine) : Effect.void,
      ),
      Effect.andThen(following.forgotten(name)),
      Effect.as<SandboxOutcome>({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.PAUSE },
      }),
    );

  const stopped = (name: string) =>
    standing(name).pipe(
      Effect.flatMap((machine) => (isRunning(machine) ? stoppedNow(name) : Effect.void)),
      Effect.andThen(following.forgotten(name)),
      Effect.as<SandboxOutcome>({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.STOP },
      }),
    );

  const stateOf = (machine: SmolvmMachine | undefined): SandboxOutcome => ({
    outcome: SANDBOX_OUTCOME.DONE,
    answer:
      machine === undefined
        ? { kind: SANDBOX_REQUEST_KIND.GET, state: SANDBOX_VM_STATE.MISSING }
        : {
            kind: SANDBOX_REQUEST_KIND.GET,
            state: vmStateOf(machine),
            arch,
            ...sessionOf(machine),
          },
  });

  const putAwayUnruled = (name: string) =>
    stoppedNow(name).pipe(
      Effect.andThen(following.forgotten(name)),
      Effect.andThen(smolvmMachine(socket, name)),
      Effect.catchTag("VmMissing", () => Effect.succeed(undefined)),
      Effect.flatMap((now) =>
        now !== undefined && runsUnruled(now)
          ? Effect.fail(new VmStepFailed({ reason: REASON.EGRESS_UNRULED }))
          : Effect.succeed(now),
      ),
    );

  const readPutAwayIfUnruled = (name: string) =>
    Effect.flatMap(smolvmMachine(socket, name), (machine) =>
      machine !== undefined && runsUnruled(machine)
        ? putAwayUnruled(name)
        : Effect.succeed(machine),
    );

  const deleted = (name: string) =>
    Effect.as(
      Effect.andThen(
        smolvmDelete(socket, name),
        Effect.andThen(following.forgotten(name), decider.forget(name)),
      ),
      {
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
      } satisfies SandboxOutcome,
    );

  const syncedAndStopped = (name: string) =>
    ran(name, "flushing the seed to its disk", {
      command: ["sync"],
      user: ROOT,
      timeoutSeconds: STEP_EXEC_SECONDS,
    }).pipe(Effect.andThen(stoppedNow(name)));

  const flushedAndStopped = (name: string, machine: SmolvmMachine) => {
    if (isRunning(machine)) return syncedAndStopped(name);

    if (!isPaused(machine)) return Effect.void;

    const resumedNow = Effect.flatMap(interceptorOf(name, machine), (interceptor) =>
      smolvmResume(socket, name, interceptor),
    );

    return Effect.flatMap(resumedNow, (resumed) => {
      if (resumed.kind === SMOLVM_RESUMED.RESUMED) return syncedAndStopped(name);

      if (resumed.kind === SMOLVM_RESUMED.MISSING) return Effect.fail(new VmMissing());

      return stoppedNow(name);
    });
  };

  const seedSpaceChecked = (base: string) =>
    disk === undefined
      ? Effect.void
      : Effect.gen(function* () {
          const available = yield* disk.availableForSeed();

          if (available === undefined || available >= SMOLVM_DISK.SEED_MIN_FREE_BYTES) return;
          const { report } = yield* Reporter;

          report(
            `${PRODUCT_NAME} host: refused publishing seed ${base} because free disk space is low.`,
            {
              reason: `${available} bytes free, ${SMOLVM_DISK.SEED_MIN_FREE_BYTES} bytes required`,
            },
          );

          return yield* new VmStepFailed({ reason: REASON.DISK_LOW });
        });

  const published = (name: string, base: string) =>
    seedSpaceChecked(base).pipe(
      Effect.andThen(standing(name)),
      Effect.flatMap((machine) => flushedAndStopped(name, machine)),
      Effect.andThen(following.forgotten(name)),
      Effect.andThen(smolvmPublishCacheDisk(socket, name, base)),
      Effect.flatMap(
        (outcome): Effect.Effect<SandboxOutcome, VmMissing> =>
          outcome.kind === SMOLVM_PUBLISHED.MISSING
            ? Effect.fail(new VmMissing())
            : Effect.succeed({
                outcome: SANDBOX_OUTCOME.DONE,
                answer: {
                  kind: SANDBOX_REQUEST_KIND.PUBLISH_SEED,
                  sizeBytes: outcome.published.sizeBytes,
                },
              }),
      ),
    );

  const seedDeleted = (base: string) =>
    Effect.flatMap(
      smolvmDeleteCacheBase(socket, base),
      (deleted): Effect.Effect<SandboxOutcome, VmStepFailed> =>
        deleted === SMOLVM_BASE_DELETED.IN_USE
          ? Effect.fail(new VmStepFailed({ reason: REASON.SEED_IN_USE }))
          : Effect.succeed({
              outcome: SANDBOX_OUTCOME.DONE,
              answer: { kind: SANDBOX_REQUEST_KIND.DELETE_SEED },
            }),
    );

  const answered = (
    name: string,
    request: VmRequest,
  ): Effect.Effect<Answered, AnswerFailure | VmMissing, Reporter | HttpClient.HttpClient> =>
    Match.value(request).pipe(
      Match.discriminatorsExhaustive("kind")({
        [SANDBOX_REQUEST_KIND.CREATE]: ({ args }) => created(name, args),
        [SANDBOX_REQUEST_KIND.START]: () => Effect.map(started(name), settledNow),
        [SANDBOX_REQUEST_KIND.RESUME]: () => Effect.map(resumed(name), settledNow),
        [SANDBOX_REQUEST_KIND.PAUSE]: () => Effect.map(paused(name), settledNow),
        [SANDBOX_REQUEST_KIND.STOP]: () => Effect.map(stopped(name), settledNow),
        [SANDBOX_REQUEST_KIND.GET]: () =>
          Effect.map(readPutAwayIfUnruled(name), (machine) => settledNow(stateOf(machine))),
        [SANDBOX_REQUEST_KIND.DELETE]: () => Effect.map(deleted(name), settledNow),
        [SANDBOX_REQUEST_KIND.PUBLISH_SEED]: ({ args }) =>
          Effect.map(published(name, args.base), settledNow),
        [SANDBOX_REQUEST_KIND.DELETE_SEED]: ({ args }) =>
          Effect.map(seedDeleted(args.base), settledNow),
      }),
    );

  const commandAnswered = commandAnswers(socket, decider, following);

  const stepAnswered = (
    name: string,
    step: SandboxRequest,
  ): Effect.Effect<Answered, never, Reporter | HttpClient.HttpClient> => {
    if (!isAnswered(step)) return Effect.succeed(settledNow(UNSUPPORTED));

    return (
      isVmRequest(step) ? answered(name, step) : Effect.map(commandAnswered(name, step), settledNow)
    ).pipe(
      Effect.catchTag("VmMissing", () => Effect.succeed(settledNow(MISSING))),
      Effect.catch((failure) => Effect.succeed(settledNow(failed(reasonOf(failure))))),
    );
  };

  return (
    claimed: ClaimedSandboxRequest,
  ): Effect.Effect<Answered, never, Reporter | HttpClient.HttpClient> => {
    if (!ANSWERED_KINDS.has(claimed.kind)) return Effect.succeed(settledNow(UNSUPPORTED));
    const request = decodeRequest({ kind: claimed.kind, args: claimed.args });

    if (Option.isNone(request)) return Effect.succeed(settledNow(failed(REASON.UNREAD)));

    return stepAnswered(claimed.sandboxName, request.value);
  };
};

const stoppedLeftRunning = (socket: string) =>
  Effect.catch(smolvmDrain(socket), () =>
    Effect.flatMap(Reporter, ({ report }) =>
      Effect.sync(() => report("the VMs left running from before this host started did not stop")),
    ),
  );

export function composeSandboxRequests(
  dependencies: SandboxRequestsDependencies,
): Effect.Effect<Composer, never, Reporter | HttpClient.HttpClient | FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const {
      deviceId,
      client,
      socket,
      decider,
      seeds,
      machines,
      diskFreeBytes: readDiskFree,
      arch,
      capacity,
      serve,
      switchedOn,
      reporting,
    } = dependencies;

    const fileSystem = yield* FileSystem.FileSystem;
    const gate = yield* SubscriptionRef.make(false);
    const serving = yield* SubscriptionRef.make(false);

    const askingNow = Stream.zipLatest(
      SubscriptionRef.changes(gate),
      SubscriptionRef.changes(serving),
    ).pipe(
      Stream.map(([on, up]) => on && up),
      Stream.changes,
    );

    const asking = askingNow.pipe(
      Stream.filter((now) => now),
      Stream.runHead,
    );

    const servedNow = (now: HostVmsServe) => {
      if (now.state === SMOLVM_SERVE_STATE.UNANSWERED) return SubscriptionRef.set(serving, false);

      if (!now.restarted) return SubscriptionRef.set(serving, true);

      return SubscriptionRef.set(serving, false).pipe(
        Effect.andThen(stoppedLeftRunning(socket)),
        Effect.andThen(SubscriptionRef.set(serving, true)),
      );
    };

    const services = yield* Effect.context<Reporter | HttpClient.HttpClient>();
    const inFlight = new Set<string>();
    const lanes = new Map<string, WaitingSandboxRequest[]>();
    const touched = new Map<string, number>();
    let touches = 0;

    const touch = (name: string) => {
      touches += 1;
      touched.set(name, touches);
    };

    const active = new Map<string, number>();
    const reserved = new Set<string>();

    const activeMoved = (name: string, by: number) => {
      const now = (active.get(name) ?? 0) + by;

      if (now > 0) active.set(name, now);
      else active.delete(name);
    };

    const untouchedSince = (name: string, mark: number) =>
      !lanes.has(name) && !active.has(name) && (touched.get(name) ?? 0) <= mark;

    const delivered = (id: string, outcome: SandboxOutcome) =>
      client.answerSandboxRequest(deviceId, id, outcome).pipe(
        Effect.flatMap((saved) => (saved ? Effect.void : Effect.fail(new AnswerUnsaved()))),
        Effect.retry({
          times: ANSWER_RESENT.TIMES,
          schedule: Schedule.spaced(ANSWER_RESENT.EVERY),
        }),
        Effect.catch(() =>
          Effect.flatMap(Reporter, ({ report }) =>
            Effect.sync(() => report("the service did not keep a sandbox request's answer")),
          ),
        ),
      );

    const followed = (
      answering: FiberSet.FiberSet,
      outcomeOf: (
        claimed: ClaimedSandboxRequest,
      ) => Effect.Effect<Answered, never, Reporter | HttpClient.HttpClient>,
    ) => {
      const answered = (waiting: WaitingSandboxRequest) =>
        Effect.gen(function* () {
          const claimed = yield* client.claimSandboxRequest(deviceId, waiting.id);

          if (claimed === undefined || !("args" in claimed)) return;
          const { outcome, settled } = yield* outcomeOf(claimed);
          yield* delivered(claimed.id, outcome);
          yield* settled;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              inFlight.delete(waiting.id);
              activeMoved(waiting.sandboxName, -1);
              touch(waiting.sandboxName);
            }),
          ),
        );

      const laneRun = (
        name: string,
      ): Effect.Effect<void, never, Reporter | HttpClient.HttpClient> =>
        Effect.suspend(() => {
          const next = lanes.get(name)?.shift();

          if (next === undefined) {
            lanes.delete(name);

            return Effect.void;
          }

          return Effect.andThen(answered(next), laneRun(name));
        });

      const queued = (request: WaitingSandboxRequest) =>
        Effect.suspend(() => {
          inFlight.add(request.id);
          activeMoved(request.sandboxName, 1);
          touch(request.sandboxName);

          const lane = lanes.get(request.sandboxName);

          if (!LANED_KINDS.has(request.kind) && !reserved.has(request.sandboxName)) {
            return Effect.asVoid(FiberSet.run(answering, answered(request)));
          }

          if (lane !== undefined) return Effect.sync(() => lane.push(request));
          lanes.set(request.sandboxName, [request]);

          return Effect.asVoid(FiberSet.run(answering, laneRun(request.sandboxName)));
        });

      const lanesResumed = (name: string) =>
        Effect.suspend(() =>
          lanes.get(name)?.length === 0
            ? Effect.sync(() => lanes.delete(name))
            : Effect.asVoid(FiberSet.run(answering, laneRun(name))),
        );

      const guard: HostVmGuard = {
        mark: () => touches,
        untouchedSince,
        held: (name, mark, work) =>
          Effect.suspend(() => {
            if (!untouchedSince(name, mark)) return Effect.succeed(false);
            lanes.set(name, []);
            reserved.add(name);

            return Effect.ensuring(
              work,
              Effect.andThen(
                Effect.sync(() => reserved.delete(name)),
                lanesResumed(name),
              ),
            );
          }),
        settled: (mark) => {
          for (const [name, at] of touched) {
            if (at <= mark) touched.delete(name);
          }
        },
      };

      const loop = Effect.forever(
        Effect.gen(function* () {
          yield* asking;
          const requests = yield* client.sandboxRequests(deviceId);
          const fresh = (requests ?? []).filter((request) => !inFlight.has(request.id));

          if (fresh.length === 0) return yield* Effect.sleep(REREAD);

          yield* Effect.forEach(fresh, queued, { discard: true });
        }),
      );

      return { loop, guard };
    };

    const lifetime = Effect.gen(function* () {
      yield* Effect.forkScoped(
        Stream.runForEach(switchedOn, (on) => SubscriptionRef.set(gate, on)),
      );

      yield* Effect.forkScoped(Stream.runForEach(serve, servedNow));
      const answering = yield* FiberSet.make();
      const followers = yield* FiberSet.make();

      const diskGuard: DiskGuard | undefined =
        machines === undefined
          ? undefined
          : {
              availableForPause: () => (readDiskFree ?? diskFreeBytes)(machines),
              availableForSeed: () => (readDiskFree ?? diskFreeBytes)(seeds),
              cleanVmPause: (name, includeStaging) =>
                Effect.ignore(
                  cleanupVmPauseScratch(machines, name, { includeStaging }).pipe(
                    Effect.provideService(FileSystem.FileSystem, fileSystem),
                  ),
                ),
              sweep: (pausingVms) =>
                Effect.andThen(
                  Effect.ignore(sweepSmolvmScratch(machines, { pausingVms })),
                  Effect.ignore(pruneSmolvmImageSeeds(machines)),
                ).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem)),
            };

      const outcomeOf = vmAnswers(
        socket,
        decider,
        arch,
        capacity,
        commandFollowing(socket, followers),
        seedFilesIn(fileSystem, seeds),
        diskGuard,
      );

      const { loop, guard } = followed(answering, outcomeOf);
      yield* Effect.forkScoped(loop);

      if (reporting !== undefined) {
        const reportedNow = hostVmsReported({
          deviceId,
          client: reporting.client,
          socket,
          unknownFile: reporting.unknownFile,
          machines,
          guard,
          forget: decider.forget,
        }).pipe(Effect.provideService(FileSystem.FileSystem, fileSystem));

        const reconnected = askingNow.pipe(
          Stream.filter((now) => !now),
          Stream.runHead,
          Effect.andThen(asking),
        );

        yield* Effect.forkScoped(
          Effect.forever(
            asking.pipe(
              Effect.andThen(reportedNow),
              Effect.andThen(Effect.raceFirst(Effect.sleep(HOST_VM_REPORT.EVERY), reconnected)),
            ),
          ),
        );
      }
    }).pipe(Effect.provideContext(services));

    return { methods: {}, lifetime } satisfies Composer;
  });
}
