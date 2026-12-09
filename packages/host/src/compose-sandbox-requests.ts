import type { HostedDeviceAgentClient } from "@repo/features";
import type { DeviceArch } from "@repo/features/device-agent-wire";
import {
  type ClaimedSandboxRequest,
  SANDBOX_IMAGE_REPOSITORY,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
  type SandboxRequest,
  sandboxRequestSchema,
  type WaitingSandboxRequest,
} from "@repo/features/sandbox-request-wire";
import {
  Clock,
  Data,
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
  Stream,
  SubscriptionRef,
} from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { Composer } from "./composer.js";
import { type HostVmsServe, SMOLVM_SERVE_STATE } from "./daemon/host-vms.js";
import { Reporter } from "./effect/seams.js";
import {
  SMOLVM_MACHINE_STATE,
  type SmolvmCreate,
  type SmolvmExec,
  type SmolvmExecAsk,
  type SmolvmFailure,
  type SmolvmMachine,
  smolvmCreate,
  smolvmDelete,
  smolvmDrain,
  smolvmExec,
  smolvmMachine,
  smolvmNameTaken,
  smolvmStart,
  smolvmStop,
} from "./node/smolvm-client.js";

const REREAD = Duration.seconds(2);

const ANSWER_RESENT = { TIMES: 3, EVERY: Duration.seconds(5) } as const;

const DELETE_RESENT = { TIMES: 3, EVERY: Duration.seconds(5) } as const;

const CREATE_DEADLINE = Duration.millis(SANDBOX_REQUEST_BOUNDS.CREATE_DEADLINE_MS);

const LEFTOVER_REREAD = Duration.seconds(5);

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

const REASON = {
  UNANSWERED: "smolvm did not answer",
  UNREAD: "the request's arguments did not read",
  MISSING: "no VM by this name stands on this machine",
  CREATE_DEADLINE: "the VM was not made within 30 minutes",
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
  readonly serve: Stream.Stream<HostVmsServe>;
  readonly switchedOn: Stream.Stream<boolean>;
}

type VmRequest = Extract<
  SandboxRequest,
  {
    readonly kind:
      | typeof SANDBOX_REQUEST_KIND.CREATE
      | typeof SANDBOX_REQUEST_KIND.START
      | typeof SANDBOX_REQUEST_KIND.STOP
      | typeof SANDBOX_REQUEST_KIND.GET
      | typeof SANDBOX_REQUEST_KIND.DELETE;
  }
>;

type VmArgs<K extends VmRequest["kind"]> = Extract<VmRequest, { readonly kind: K }>["args"];

const VM_KINDS: ReadonlySet<string> = new Set<VmRequest["kind"]>([
  SANDBOX_REQUEST_KIND.CREATE,
  SANDBOX_REQUEST_KIND.START,
  SANDBOX_REQUEST_KIND.STOP,
  SANDBOX_REQUEST_KIND.GET,
  SANDBOX_REQUEST_KIND.DELETE,
]);

const failed = (reason: string): SandboxOutcome => ({
  outcome: SANDBOX_OUTCOME.FAILED,
  reason: reason.slice(0, SANDBOX_REQUEST_BOUNDS.REASON_CHARS),
});

const UNSUPPORTED: SandboxOutcome = { outcome: SANDBOX_OUTCOME.UNSUPPORTED };

class VmStepFailed extends Data.TaggedError("VmStepFailed")<{ readonly reason: string }> {}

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
    SmolvmRefused: (refused) => refused.error,
    SmolvmUnanswered: () => REASON.UNANSWERED,
    VmStepFailed: (step) => step.reason,
  }),
);

const isVmRequest = (request: SandboxRequest): request is VmRequest => VM_KINDS.has(request.kind);

const vmAnswers = (socket: string, arch: DeviceArch) => {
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

  const deletedAfterFailure = (name: string) =>
    smolvmDelete(socket, name).pipe(
      Effect.retry({ times: DELETE_RESENT.TIMES, schedule: Schedule.spaced(DELETE_RESENT.EVERY) }),
      Effect.catch(() =>
        Effect.flatMap(Reporter, ({ report }) =>
          Effect.sync(() => report("a VM whose create failed was not deleted")),
        ),
      ),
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

  const made = (name: string, args: VmArgs<typeof SANDBOX_REQUEST_KIND.CREATE>) =>
    madeUnderFreeName({
      name,
      image: `${SANDBOX_IMAGE_REPOSITORY}@${args.image}`,
      cpus: args.vcpus,
      memoryMb: args.memoryMib,
      network: true,
      env: args.env ?? {},
    }).pipe(
      Effect.tapError((failure) =>
        Predicate.isTagged(failure, "SmolvmRefused") && !smolvmNameTaken(failure)
          ? deletedAfterFailure(name)
          : Effect.void,
      ),
      Effect.catchTag("SmolvmUnanswered", () => Effect.fail(new CreateUnanswered())),
      Effect.andThen(
        smolvmStart(socket, name).pipe(
          Effect.andThen(madeUser(name, args.user, args.homeFolders)),
          Effect.onError(() => deletedAfterFailure(name)),
        ),
      ),
      Effect.as<SandboxOutcome>({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.CREATE, arch },
      }),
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

  const started = (name: string) =>
    standing(name).pipe(
      Effect.flatMap((machine) =>
        machine.state === SMOLVM_MACHINE_STATE.RUNNING ? Effect.void : smolvmStart(socket, name),
      ),
      Effect.as<SandboxOutcome>({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.START },
      }),
    );

  const stopped = (name: string) =>
    standing(name).pipe(
      Effect.flatMap((machine) =>
        machine.state === SMOLVM_MACHINE_STATE.RUNNING ? smolvmStop(socket, name) : Effect.void,
      ),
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
            state:
              machine.state === SMOLVM_MACHINE_STATE.RUNNING
                ? SANDBOX_VM_STATE.RUNNING
                : SANDBOX_VM_STATE.STOPPED,
            arch,
          },
  });

  const deleted = (name: string) =>
    Effect.as(smolvmDelete(socket, name), {
      outcome: SANDBOX_OUTCOME.DONE,
      answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
    } satisfies SandboxOutcome);

  const answered = (
    name: string,
    request: VmRequest,
  ): Effect.Effect<Answered, AnswerFailure, Reporter | HttpClient.HttpClient> =>
    Match.value(request).pipe(
      Match.discriminatorsExhaustive("kind")({
        [SANDBOX_REQUEST_KIND.CREATE]: ({ args }) => created(name, args),
        [SANDBOX_REQUEST_KIND.START]: () => Effect.map(started(name), settledNow),
        [SANDBOX_REQUEST_KIND.STOP]: () => Effect.map(stopped(name), settledNow),
        [SANDBOX_REQUEST_KIND.GET]: () =>
          Effect.map(smolvmMachine(socket, name), (machine) => settledNow(stateOf(machine))),
        [SANDBOX_REQUEST_KIND.DELETE]: () => Effect.map(deleted(name), settledNow),
      }),
    );

  return (
    claimed: ClaimedSandboxRequest,
  ): Effect.Effect<Answered, never, Reporter | HttpClient.HttpClient> => {
    if (!VM_KINDS.has(claimed.kind)) return Effect.succeed(settledNow(UNSUPPORTED));
    const request = decodeRequest({ kind: claimed.kind, args: claimed.args });

    if (Option.isNone(request) || !isVmRequest(request.value)) {
      return Effect.succeed(settledNow(failed(REASON.UNREAD)));
    }

    return answered(claimed.sandboxName, request.value).pipe(
      Effect.catch((failure) => Effect.succeed(settledNow(failed(reasonOf(failure))))),
    );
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
): Effect.Effect<Composer, never, Reporter | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const { deviceId, client, socket, arch, serve, switchedOn } = dependencies;
    const gate = yield* SubscriptionRef.make(false);
    const serving = yield* SubscriptionRef.make(false);

    const asking = Stream.zipLatest(
      SubscriptionRef.changes(gate),
      SubscriptionRef.changes(serving),
    ).pipe(
      Stream.filter(([on, up]) => on && up),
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
    const outcomeOf = vmAnswers(socket, arch);
    const inFlight = new Set<string>();
    const lanes = new Map<string, WaitingSandboxRequest[]>();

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

    const answered = (waiting: WaitingSandboxRequest) =>
      Effect.gen(function* () {
        const claimed = yield* client.claimSandboxRequest(deviceId, waiting.id);

        if (claimed === undefined || !("args" in claimed)) return;
        const { outcome, settled } = yield* outcomeOf(claimed);
        yield* delivered(claimed.id, outcome);
        yield* settled;
      }).pipe(Effect.ensuring(Effect.sync(() => inFlight.delete(waiting.id))));

    const laneRun = (name: string): Effect.Effect<void, never, Reporter | HttpClient.HttpClient> =>
      Effect.suspend(() => {
        const next = lanes.get(name)?.shift();

        if (next === undefined) {
          lanes.delete(name);

          return Effect.void;
        }

        return Effect.andThen(answered(next), laneRun(name));
      });

    const queued = (answering: FiberSet.FiberSet, request: WaitingSandboxRequest) =>
      Effect.suspend(() => {
        inFlight.add(request.id);
        const lane = lanes.get(request.sandboxName);

        if (lane !== undefined) return Effect.sync(() => lane.push(request));
        lanes.set(request.sandboxName, [request]);

        return Effect.asVoid(FiberSet.run(answering, laneRun(request.sandboxName)));
      });

    const followed = (answering: FiberSet.FiberSet) =>
      Effect.forever(
        Effect.gen(function* () {
          yield* asking;
          const requests = yield* client.sandboxRequests(deviceId);
          const fresh = (requests ?? []).filter((request) => !inFlight.has(request.id));

          if (fresh.length === 0) return yield* Effect.sleep(REREAD);

          yield* Effect.forEach(fresh, (request) => queued(answering, request), { discard: true });
        }),
      );

    const lifetime = Effect.gen(function* () {
      yield* Effect.forkScoped(
        Stream.runForEach(switchedOn, (on) => SubscriptionRef.set(gate, on)),
      );

      yield* Effect.forkScoped(Stream.runForEach(serve, servedNow));
      const answering = yield* FiberSet.make();
      yield* Effect.forkScoped(followed(answering));
    }).pipe(Effect.provideContext(services));

    return { methods: {}, lifetime } satisfies Composer;
  });
}
