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
  Data,
  Duration,
  Effect,
  FiberSet,
  Match,
  Option,
  Schedule,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { Composer } from "./composer.js";
import { Reporter } from "./effect/seams.js";
import {
  SMOLVM_MACHINE_STATE,
  type SmolvmExec,
  type SmolvmExecAsk,
  type SmolvmFailure,
  type SmolvmMachine,
  smolvmCreate,
  smolvmDelete,
  smolvmDrain,
  smolvmExec,
  smolvmMachine,
  smolvmStart,
  smolvmStop,
} from "./node/smolvm-client.js";

const REREAD = Duration.seconds(2);

const ANSWER_RESENT = { TIMES: 3, EVERY: Duration.seconds(5) } as const;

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

type AnswerFailure = SmolvmFailure | VmStepFailed;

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

  const created = (name: string, args: VmArgs<typeof SANDBOX_REQUEST_KIND.CREATE>) => {
    if (args.source !== undefined || args.branchable) return Effect.succeed(UNSUPPORTED);

    return smolvmCreate(socket, {
      name,
      image: `${SANDBOX_IMAGE_REPOSITORY}@${args.image}`,
      cpus: args.vcpus,
      memoryMb: args.memoryMib,
      network: true,
    }).pipe(
      Effect.tapErrorTag("SmolvmUnanswered", () => Effect.ignore(smolvmDelete(socket, name))),
      Effect.andThen(
        smolvmStart(socket, name).pipe(
          Effect.andThen(madeUser(name, args.user, args.homeFolders)),
          Effect.onError(() => Effect.ignore(smolvmDelete(socket, name))),
        ),
      ),
      Effect.as<SandboxOutcome>({
        outcome: SANDBOX_OUTCOME.DONE,
        answer: { kind: SANDBOX_REQUEST_KIND.CREATE, arch },
      }),
    );
  };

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
  ): Effect.Effect<SandboxOutcome, AnswerFailure> =>
    Match.value(request).pipe(
      Match.discriminatorsExhaustive("kind")({
        [SANDBOX_REQUEST_KIND.CREATE]: ({ args }) => created(name, args),
        [SANDBOX_REQUEST_KIND.START]: () => started(name),
        [SANDBOX_REQUEST_KIND.STOP]: () => stopped(name),
        [SANDBOX_REQUEST_KIND.GET]: () => Effect.map(smolvmMachine(socket, name), stateOf),
        [SANDBOX_REQUEST_KIND.DELETE]: () => deleted(name),
      }),
    );

  return (claimed: ClaimedSandboxRequest): Effect.Effect<SandboxOutcome> => {
    if (!VM_KINDS.has(claimed.kind)) return Effect.succeed(UNSUPPORTED);
    const request = decodeRequest({ kind: claimed.kind, args: claimed.args });

    if (Option.isNone(request) || !isVmRequest(request.value)) {
      return Effect.succeed(failed(REASON.UNREAD));
    }

    return answered(claimed.sandboxName, request.value).pipe(
      Effect.catch((failure) => Effect.succeed(failed(reasonOf(failure)))),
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
    const { deviceId, client, socket, arch, switchedOn } = dependencies;
    const gate = yield* SubscriptionRef.make(false);

    const asking = SubscriptionRef.changes(gate).pipe(
      Stream.filter((on) => on),
      Stream.runHead,
    );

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
        const outcome = yield* outcomeOf(claimed);
        yield* delivered(claimed.id, outcome);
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

      yield* stoppedLeftRunning(socket);
      const answering = yield* FiberSet.make();
      yield* Effect.forkScoped(followed(answering));
    }).pipe(Effect.provideContext(services));

    return { methods: {}, lifetime } satisfies Composer;
  });
}
