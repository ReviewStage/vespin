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
  Result,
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
  smolvmCreate,
  smolvmDelete,
  smolvmExec,
  smolvmMachine,
  smolvmMachines,
  smolvmStart,
  smolvmStop,
} from "./node/smolvm-client.js";

const REREAD = Duration.seconds(2);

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
        }).pipe(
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
      }

      case SANDBOX_REQUEST_KIND.START:
        return standing(name).pipe(
          Effect.flatMap((machine) =>
            machine.state === SMOLVM_MACHINE_STATE.RUNNING
              ? Effect.void
              : smolvmStart(socket, name),
          ),
          Effect.as<SandboxOutcome>({
            outcome: SANDBOX_OUTCOME.DONE,
            answer: { kind: SANDBOX_REQUEST_KIND.START },
          }),
        );
      case SANDBOX_REQUEST_KIND.STOP:
        return standing(name).pipe(
          Effect.flatMap((machine) =>
            machine.state === SMOLVM_MACHINE_STATE.RUNNING ? smolvmStop(socket, name) : Effect.void,
          ),
          Effect.as<SandboxOutcome>({
            outcome: SANDBOX_OUTCOME.DONE,
            answer: { kind: SANDBOX_REQUEST_KIND.STOP },
          }),
        );
      case SANDBOX_REQUEST_KIND.GET:
        return Effect.map(
          smolvmMachine(socket, name),
          (machine): SandboxOutcome => ({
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
        return Effect.as(smolvmDelete(socket, name), {
          outcome: SANDBOX_OUTCOME.DONE,
          answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
        } satisfies SandboxOutcome);
    }
  };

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
    const outcomeOf = vmAnswers(socket, arch);
    const inFlight = new Set<string>();

    const answered = (waiting: WaitingSandboxRequest) =>
      Effect.gen(function* () {
        const claimed = yield* client.claimSandboxRequest(deviceId, waiting.id);

        if (claimed === undefined || !("args" in claimed)) return;
        const outcome = yield* outcomeOf(claimed);
        yield* client.answerSandboxRequest(deviceId, claimed.id, outcome);
      }).pipe(Effect.ensuring(Effect.sync(() => inFlight.delete(waiting.id))));

    const followed = (answering: FiberSet.FiberSet) =>
      Effect.forever(
        Effect.gen(function* () {
          yield* asking;
          const requests = yield* client.sandboxRequests(deviceId);
          const fresh = (requests ?? []).filter((request) => !inFlight.has(request.id));

          if (fresh.length === 0) return yield* Effect.sleep(REREAD);

          for (const request of fresh) {
            inFlight.add(request.id);
            yield* FiberSet.run(answering, answered(request));
          }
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
