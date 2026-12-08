import { createHash } from "node:crypto";
import { zstdDecompressSync } from "node:zlib";
import type { HostedDeviceAgentClient } from "@repo/features";
import type { DeviceArch } from "@repo/features/device-agent-wire";
import {
  type ClaimedSandboxRequest,
  SANDBOX_FILE_ENCODING,
  SANDBOX_IMAGE_REPOSITORY,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxFile,
  type SandboxOutcome,
  type SandboxRequest,
  type SandboxStep,
  type SandboxStepOutcome,
  sandboxRequestSchema,
  type WaitingSandboxRequest,
} from "@repo/features/sandbox-request-wire";
import {
  Data,
  Deferred,
  Duration,
  Effect,
  Fiber,
  FiberSet,
  Match,
  Option,
  Result,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { Composer } from "./composer.js";
import { Reporter } from "./effect/seams.js";
import {
  SMOLVM_MACHINE_STATE,
  SMOLVM_STREAM,
  type SmolvmCredentialBinding,
  type SmolvmExec,
  type SmolvmExecAsk,
  type SmolvmExecSession,
  type SmolvmFailure,
  smolvmCreate,
  smolvmDelete,
  smolvmExec,
  smolvmExecSessionKill,
  smolvmExecSessionRead,
  smolvmExecSessionStart,
  smolvmExecSessionStdin,
  smolvmFileWrite,
  smolvmMachine,
  smolvmMachines,
  smolvmSetCredentialBindings,
  smolvmSetCredentialValues,
  smolvmStart,
  smolvmStop,
} from "./node/smolvm-client.js";

const REREAD = Duration.seconds(2);

const FOLLOW = {
  WAIT_SECONDS: 30,
  RETRY: Duration.seconds(1),
  UNREAD_LIMIT: 60,
} as const;

const decodeOwnerIds = Schema.decodeUnknownOption(
  Schema.Tuple([Schema.NumberFromString, Schema.NumberFromString]),
);

const MS_PER_SECOND = 1000;

const BATCH_ENVELOPE_BYTES = 64 * 1024;

const OWNER_IDS = ["set -eu", 'id -u "$1"', 'id -g "$1"'].join("\n");

const ROOT = "root";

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

const CREDENTIAL_BINDING_PREFIX = "vespin-";

const CREDENTIAL_BINDING_HASH_CHARS = 32;

const REASON = {
  UNANSWERED: "smolvm did not answer",
  UNREAD: "the request's arguments did not read",
  MISSING: "no VM by this name stands on this machine",
  NO_COMMAND: "no command by this id runs in this VM",
  ENDED: "the command ended without an exit code",
  OWNER_UNREAD: "the owner's uid and gid did not read",
  UNFOLLOWED: "the command's output stopped reading",
  VM_LEFT: "the VM stopped or was deleted",
  UNDECODED: "a file's contents did not decompress",
  STDIN_UNAPPLIED: "smolvm did not apply the write",
  ANSWER_TOO_LARGE: "the batch's answers ran past the answer's size limit",
} as const;

const decodeRequest = Schema.decodeUnknownOption(sandboxRequestSchema);

type SandboxRequestsClient = Pick<
  HostedDeviceAgentClient,
  "sandboxRequests" | "claimSandboxRequest" | "answerSandboxRequest"
>;

interface SandboxRequestsDependencies {
  readonly deviceId: string;
  readonly client: SandboxRequestsClient;
  readonly socket: string;
  readonly arch: DeviceArch;
  readonly switchedOn: Stream.Stream<boolean>;
}

type RequestOf<Kind extends SandboxStep["kind"]> = Extract<SandboxStep, { readonly kind: Kind }>;

type VmRequest = RequestOf<
  | typeof SANDBOX_REQUEST_KIND.CREATE
  | typeof SANDBOX_REQUEST_KIND.START
  | typeof SANDBOX_REQUEST_KIND.STOP
  | typeof SANDBOX_REQUEST_KIND.GET
  | typeof SANDBOX_REQUEST_KIND.DELETE
  | typeof SANDBOX_REQUEST_KIND.SET_CREDENTIALS
>;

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
  SANDBOX_REQUEST_KIND.GET,
  SANDBOX_REQUEST_KIND.DELETE,
  SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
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

const ANSWERED_KINDS: ReadonlySet<string> = new Set<SandboxRequest["kind"]>([
  ...VM_KIND_LIST,
  ...COMMAND_KIND_LIST,
  SANDBOX_REQUEST_KIND.BATCH,
]);

const STEP_KINDS: ReadonlySet<string> = new Set([...VM_KIND_LIST, ...COMMAND_KIND_LIST]);

type CommandEnd = { readonly exitCode: number } | { readonly reason: string };

interface CommandStdin {
  readonly one: Semaphore.Semaphore;
  readonly written: Set<string>;
  applied: number | undefined;
}

interface FollowedCommand {
  readonly ended: Deferred.Deferred<CommandEnd>;
  readonly read: Deferred.Deferred<void>;
  readonly stdin: CommandStdin;
  gone: boolean;
  stderr: Buffer;
  fiber: Fiber.Fiber<void> | undefined;
}

interface CommandFollowing {
  readonly followed: (name: string, commandId: string) => Effect.Effect<FollowedCommand>;
  readonly forgotten: (name: string) => Effect.Effect<void>;
}

type CredentialsRequest = RequestOf<typeof SANDBOX_REQUEST_KIND.SET_CREDENTIALS>;

interface CredentialTarget {
  readonly host: string;
  readonly header: string;
}

const smolvmBindingName = (target: CredentialTarget) =>
  `${CREDENTIAL_BINDING_PREFIX}${createHash("sha256")
    .update(JSON.stringify([target.host.toLowerCase(), target.header.toLowerCase()]))
    .digest("hex")
    .slice(0, CREDENTIAL_BINDING_HASH_CHARS)}`;

const smolvmBinding = (target: CredentialTarget): SmolvmCredentialBinding => ({
  name: smolvmBindingName(target),
  allowed_hosts: [target.host.toLowerCase()],
  set_header: target.header.toLowerCase(),
});

const failed = (reason: string): SandboxStepOutcome => ({
  outcome: SANDBOX_OUTCOME.FAILED,
  reason: reason.slice(0, SANDBOX_REQUEST_BOUNDS.REASON_CHARS),
});

const UNSUPPORTED: SandboxStepOutcome = { outcome: SANDBOX_OUTCOME.UNSUPPORTED };

class VmStepFailed extends Data.TaggedError("VmStepFailed")<{ readonly reason: string }> {}

const reasonOf = Match.type<SmolvmFailure | VmStepFailed>().pipe(
  Match.tagsExhaustive({
    SmolvmRefused: (refused) => refused.error,
    SmolvmUnanswered: () => REASON.UNANSWERED,
    VmStepFailed: (step) => step.reason,
  }),
);

const isVmRequest = (request: AnsweredRequest): request is VmRequest => VM_KINDS.has(request.kind);

const isAnswered = (request: SandboxStep): request is AnsweredRequest =>
  STEP_KINDS.has(request.kind);

const head = (text: string) => text.slice(0, SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS);

const tail = (text: string) => text.slice(-SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS);

const keptTail = (kept: Buffer, more: Buffer) => {
  const joined = Buffer.concat([kept, more]);

  return joined.subarray(Math.max(0, joined.length - SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS));
};

const endOf = (session: SmolvmExecSession): CommandEnd => {
  const exitCode = session.exitCode ?? undefined;

  return exitCode === undefined ? { reason: session.error ?? REASON.ENDED } : { exitCode };
};

const commandFollowing = (socket: string, followers: FiberSet.FiberSet) => {
  const commands = new Map<string, Map<string, FollowedCommand>>();

  const endedWith = (command: FollowedCommand, end: CommandEnd) =>
    Effect.andThen(Deferred.succeed(command.ended, end), Deferred.succeed(command.read, undefined));

  const follow = (name: string, commandId: string, command: FollowedCommand) => {
    const readFrom = (after: number, unread: number): Effect.Effect<void> =>
      smolvmExecSessionRead(socket, name, commandId, {
        after,
        waitSeconds: FOLLOW.WAIT_SECONDS,
      }).pipe(
        Effect.matchEffect({
          onFailure: () =>
            unread >= FOLLOW.UNREAD_LIMIT
              ? endedWith(command, { reason: REASON.UNFOLLOWED })
              : Effect.andThen(Effect.sleep(FOLLOW.RETRY), readFrom(after, unread + 1)),
          onSuccess: (session) => {
            if (session === undefined) {
              command.gone = true;

              return endedWith(command, { reason: REASON.NO_COMMAND });
            }

            for (const chunk of session.output) {
              if (chunk.stream !== SMOLVM_STREAM.STDERR) continue;
              command.stderr = keptTail(command.stderr, Buffer.from(chunk.data, "base64"));
            }

            return session.done
              ? endedWith(command, endOf(session))
              : Effect.andThen(
                  Deferred.succeed(command.read, undefined),
                  readFrom(session.next, 0),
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

      if (standing !== undefined && !standing.gone) return standing;

      const command: FollowedCommand = {
        ended: Deferred.makeUnsafe<CommandEnd>(),
        read: Deferred.makeUnsafe<void>(),
        stdin: { one: Semaphore.makeUnsafe(1), written: new Set(), applied: undefined },
        gone: false,
        stderr: Buffer.alloc(0),
        fiber: undefined,
      };

      inVm.set(commandId, command);
      command.fiber = yield* FiberSet.run(followers, follow(name, commandId, command));

      return command;
    });

  const forgotten = (name: string) =>
    Effect.suspend(() => {
      const inVm = [...(commands.get(name)?.values() ?? [])];
      commands.delete(name);

      const fibers = inVm.flatMap((command) =>
        command.fiber === undefined ? [] : [command.fiber],
      );

      return Effect.andThen(
        Fiber.interruptAll(fibers),
        Effect.forEach(inVm, (command) => endedWith(command, { reason: REASON.VM_LEFT }), {
          discard: true,
        }),
      );
    });

  return { followed, forgotten } satisfies CommandFollowing;
};

const commandAnswers = (socket: string, following: CommandFollowing) => {
  const ownerIds = (name: string, owner: string) =>
    Effect.flatMap(
      smolvmExec(socket, name, { command: ["sh", "-c", OWNER_IDS, "sh", owner], user: ROOT }),
      (exec) => {
        const ids = Option.getOrUndefined(decodeOwnerIds(exec.stdout.trim().split("\n")));

        return exec.exitCode === 0 && ids !== undefined
          ? Effect.succeed({ uid: ids[0], gid: ids[1] })
          : Effect.fail(new VmStepFailed({ reason: REASON.OWNER_UNREAD }));
      },
    );

  const contentsOf = (file: SandboxFile) =>
    file.encoding === SANDBOX_FILE_ENCODING.ZSTD
      ? Effect.try({
          try: () =>
            zstdDecompressSync(file.contents, {
              maxOutputLength: SANDBOX_REQUEST_BOUNDS.MAX_FILE_DECODED_BYTES,
            }),
          catch: () => new VmStepFailed({ reason: REASON.UNDECODED }),
        })
      : Effect.succeed(file.contents);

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

          const applied = stdin.applied ?? (yield* frame(0, new Uint8Array()));
          const seq = applied + 1;
          const now = yield* frame(seq, args.data);
          stdin.applied = now;

          if (now < seq) return yield* new VmStepFailed({ reason: REASON.STDIN_UNAPPLIED });
          stdin.written.add(args.writeId);
        }),
      ),
    );

  const filesWritten = Effect.fnUntraced(function* (
    name: string,
    request: RequestOf<typeof SANDBOX_REQUEST_KIND.WRITE_FILES>,
  ) {
    const owners = new Map<string, { readonly uid: number; readonly gid: number }>();

    for (const file of request.args.files) {
      const ids = owners.get(file.owner) ?? (yield* ownerIds(name, file.owner));
      owners.set(file.owner, ids);
      const contents = yield* contentsOf(file);
      yield* smolvmFileWrite(socket, name, { ...file, ...ids, contents });
    }
  });

  const done = (
    answer: Extract<SandboxStepOutcome, { outcome: "done" }>["answer"],
  ): SandboxStepOutcome => ({
    outcome: SANDBOX_OUTCOME.DONE,
    answer,
  });

  return (name: string, request: CommandRequest) => {
    switch (request.kind) {
      case SANDBOX_REQUEST_KIND.RUN: {
        const { args } = request;

        return Effect.map(
          smolvmExec(socket, name, {
            command: args.command,
            user: args.user,
            env: args.env,
            cwd: args.cwd,
            timeoutSeconds: Math.ceil(args.timeoutMs / MS_PER_SECOND),
          }),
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

        return smolvmExecSessionStart(socket, name, {
          execId: args.commandId,
          command: args.command,
          user: args.user,
          env: args.env,
          cwd: args.cwd,
        }).pipe(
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

const vmAnswers = (socket: string, arch: DeviceArch, following: CommandFollowing) => {
  const ran = (name: string, step: string, ask: SmolvmExecAsk) =>
    Effect.flatMap(smolvmExec(socket, name, ask), (exec: SmolvmExec) =>
      exec.exitCode === 0
        ? Effect.succeed(exec.stdout)
        : Effect.fail(
            new VmStepFailed({
              reason: `${step} exited ${exec.exitCode}: ${exec.stderr.trim()}`,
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
    })).trim();

    yield* ran(name, `making the user ${user}`, {
      command: ["sh", "-c", MAKE_USER, "sh", user, group, ...homeFolders],
      user: ROOT,
    });
  });

  const standing = (name: string) =>
    Effect.flatMap(smolvmMachine(socket, name), (machine) =>
      machine === undefined
        ? Effect.fail(new VmStepFailed({ reason: REASON.MISSING }))
        : Effect.succeed(machine),
    );

  const credentialsSet = Effect.fnUntraced(function* (
    name: string,
    args: CredentialsRequest["args"],
  ) {
    const taken = yield* smolvmSetCredentialBindings(
      socket,
      name,
      args.bindings.map(smolvmBinding),
    );

    if (taken.atNextStart || (taken.deferred ?? []).length > 0) {
      yield* smolvmStop(socket, name);
      yield* following.forgotten(name);
      yield* smolvmStart(socket, name);
    }

    yield* smolvmSetCredentialValues(
      socket,
      name,
      Object.fromEntries(
        args.bindings.map((binding) => [smolvmBindingName(binding), binding.value]),
      ),
    );
  });

  const answered = (name: string, request: VmRequest) => {
    switch (request.kind) {
      case SANDBOX_REQUEST_KIND.CREATE: {
        const { args } = request;

        if (args.source !== undefined || args.branchable) return Effect.succeed(UNSUPPORTED);

        return smolvmCreate(socket, {
          name,
          image: `${SANDBOX_IMAGE_REPOSITORY}@${args.image}`,
          cpus: args.vcpus,
          memoryMb: args.memoryMib,
          network: true,
          credentials: (args.credentialBindings ?? []).map(smolvmBinding),
        }).pipe(
          Effect.andThen(
            smolvmStart(socket, name).pipe(
              Effect.andThen(madeUser(name, args.user, args.homeFolders)),
              Effect.onError(() => Effect.ignore(smolvmDelete(socket, name))),
            ),
          ),
          Effect.as<SandboxStepOutcome>({
            outcome: SANDBOX_OUTCOME.DONE,
            answer: { kind: SANDBOX_REQUEST_KIND.CREATE, arch },
          }),
        );
      }

      case SANDBOX_REQUEST_KIND.START:
        return standing(name).pipe(
          Effect.flatMap((machine) =>
            machine.state === SMOLVM_MACHINE_STATE.RUNNING
              ? Effect.void
              : smolvmStart(socket, name),
          ),
          Effect.as<SandboxStepOutcome>({
            outcome: SANDBOX_OUTCOME.DONE,
            answer: { kind: SANDBOX_REQUEST_KIND.START },
          }),
        );
      case SANDBOX_REQUEST_KIND.STOP:
        return standing(name).pipe(
          Effect.flatMap((machine) =>
            machine.state === SMOLVM_MACHINE_STATE.RUNNING ? smolvmStop(socket, name) : Effect.void,
          ),
          Effect.andThen(following.forgotten(name)),
          Effect.as<SandboxStepOutcome>({
            outcome: SANDBOX_OUTCOME.DONE,
            answer: { kind: SANDBOX_REQUEST_KIND.STOP },
          }),
        );
      case SANDBOX_REQUEST_KIND.GET:
        return Effect.map(
          smolvmMachine(socket, name),
          (machine): SandboxStepOutcome => ({
            outcome: SANDBOX_OUTCOME.DONE,
            answer:
              machine === undefined
                ? { kind: SANDBOX_REQUEST_KIND.GET, state: SANDBOX_VM_STATE.MISSING }
                : {
                    kind: SANDBOX_REQUEST_KIND.GET,
                    state:
                      machine.state === SMOLVM_MACHINE_STATE.RUNNING
                        ? SANDBOX_VM_STATE.RUNNING
                        : SANDBOX_VM_STATE.STOPPED,
                    arch,
                  },
          }),
        );
      case SANDBOX_REQUEST_KIND.DELETE:
        return Effect.as(Effect.andThen(smolvmDelete(socket, name), following.forgotten(name)), {
          outcome: SANDBOX_OUTCOME.DONE,
          answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
        } satisfies SandboxStepOutcome);
      case SANDBOX_REQUEST_KIND.SET_CREDENTIALS:
        return Effect.as(credentialsSet(name, request.args), {
          outcome: SANDBOX_OUTCOME.DONE,
          answer: { kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS },
        } satisfies SandboxStepOutcome);
    }
  };

  const commandAnswered = commandAnswers(socket, following);

  const stepAnswered = (name: string, step: SandboxStep): Effect.Effect<SandboxStepOutcome> => {
    if (!isAnswered(step)) return Effect.succeed(UNSUPPORTED);

    return (isVmRequest(step) ? answered(name, step) : commandAnswered(name, step)).pipe(
      Effect.catch((failure) => Effect.succeed(failed(reasonOf(failure)))),
    );
  };

  const batchAnswered = Effect.fnUntraced(function* (name: string, steps: readonly SandboxStep[]) {
    const outcomes: SandboxStepOutcome[] = [];

    let bytes = 0;

    for (const step of steps) {
      const answered = yield* stepAnswered(name, step);
      bytes += Buffer.byteLength(JSON.stringify(answered));

      const outcome =
        bytes > SANDBOX_REQUEST_BOUNDS.ANSWER_BODY_BYTES - BATCH_ENVELOPE_BYTES
          ? failed(REASON.ANSWER_TOO_LARGE)
          : answered;

      outcomes.push(outcome);

      if (outcome.outcome !== SANDBOX_OUTCOME.DONE) break;
    }

    return {
      outcome: SANDBOX_OUTCOME.DONE,
      answer: { kind: SANDBOX_REQUEST_KIND.BATCH, outcomes },
    } satisfies SandboxOutcome;
  });

  return (claimed: ClaimedSandboxRequest): Effect.Effect<SandboxOutcome> => {
    if (!ANSWERED_KINDS.has(claimed.kind)) return Effect.succeed(UNSUPPORTED);
    const request = decodeRequest({ kind: claimed.kind, args: claimed.args });

    if (Option.isNone(request)) return Effect.succeed(failed(REASON.UNREAD));
    const asked = request.value;

    return asked.kind === SANDBOX_REQUEST_KIND.BATCH
      ? batchAnswered(claimed.sandboxName, asked.args.steps)
      : stepAnswered(claimed.sandboxName, asked);
  };
};

const stoppedLeftRunning = (socket: string) =>
  Effect.gen(function* () {
    const { report } = yield* Reporter;
    const machines = yield* smolvmMachines(socket);
    const running = machines.filter((machine) => machine.state === SMOLVM_MACHINE_STATE.RUNNING);

    const stopped = yield* Effect.forEach(
      running,
      (machine) => Effect.result(smolvmStop(socket, machine.name)),
      { concurrency: "unbounded" },
    );

    const left = stopped.filter(Result.isFailure).length;

    if (left > 0) report(`${left} VM left running from before this host started did not stop`);
  }).pipe(
    Effect.catch(() =>
      Effect.flatMap(Reporter, ({ report }) =>
        Effect.sync(() => report("the VMs left running from before this host started went unread")),
      ),
    ),
  );

export function composeSandboxRequests(
  dependencies: SandboxRequestsDependencies,
): Effect.Effect<Composer, never, Reporter | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const { deviceId, client, socket, arch, switchedOn } = dependencies;
    const gate = yield* SubscriptionRef.make(false);

    const asking = SubscriptionRef.changes(gate).pipe(
      Stream.filter((on) => on),
      Stream.runHead,
    );

    const services = yield* Effect.context<Reporter | HttpClient.HttpClient>();
    const inFlight = new Set<string>();

    const followed = (
      answering: FiberSet.FiberSet,
      outcomeOf: (claimed: ClaimedSandboxRequest) => Effect.Effect<SandboxOutcome>,
    ) => {
      const answered = (claimed: ClaimedSandboxRequest) =>
        Effect.flatMap(outcomeOf(claimed), (outcome) =>
          client.answerSandboxRequest(deviceId, claimed.id, outcome),
        ).pipe(Effect.ensuring(Effect.sync(() => inFlight.delete(claimed.id))));

      const claimed = (waiting: WaitingSandboxRequest) =>
        Effect.gen(function* () {
          inFlight.add(waiting.id);
          const claim = yield* client.claimSandboxRequest(deviceId, waiting.id);

          if (claim === undefined || !("args" in claim)) {
            inFlight.delete(waiting.id);

            return;
          }

          yield* FiberSet.run(answering, answered(claim));
        });

      return Effect.forever(
        Effect.gen(function* () {
          yield* asking;
          const requests = yield* client.sandboxRequests(deviceId);
          const fresh = (requests ?? []).filter((request) => !inFlight.has(request.id));

          if (fresh.length === 0) return yield* Effect.sleep(REREAD);

          yield* Effect.forEach(fresh, claimed, { concurrency: "unbounded", discard: true });
        }),
      );
    };

    const lifetime = Effect.gen(function* () {
      yield* Effect.forkScoped(
        Stream.runForEach(switchedOn, (on) => SubscriptionRef.set(gate, on)),
      );

      yield* stoppedLeftRunning(socket);
      const answering = yield* FiberSet.make();
      const followers = yield* FiberSet.make();
      const outcomeOf = vmAnswers(socket, arch, commandFollowing(socket, followers));
      yield* Effect.forkScoped(followed(answering, outcomeOf));
    }).pipe(Effect.provideContext(services));

    return { methods: {}, lifetime } satisfies Composer;
  });
}
