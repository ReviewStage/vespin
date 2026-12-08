import { randomUUID } from "node:crypto";
import { zstdCompressSync } from "node:zlib";
import { AGENT_HOME_FOLDERS, AGENT_USER } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type HostSandbox as HostSandboxRow,
  hostMachineOf,
  hostSandboxesOnDevice,
  hostSandboxNamed,
  markHostSandboxStarted,
  markHostSandboxWanted,
  recordHostSandbox,
  recordHostSandboxArch,
} from "@repo/database/models/host-sandboxes";
import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  queueSandboxRequest,
  takeSandboxRequestOutcome,
  withdrawSandboxRequest,
} from "@repo/database/models/sandbox-request-store";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { TOPIC } from "@repo/database/sync/notification";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import {
  SANDBOX_FILE_ENCODING,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxAnswer,
  type SandboxRequest,
  type SandboxRequestKind,
  sandboxImageDigestSchema,
} from "@repo/features/sandbox-request-wire";
import {
  carriedRefusal,
  type DevicePlacement,
  type ProviderRefusal,
  ProviderRefused,
  PUT_AWAY,
  REFUSAL,
  refused,
  SANDBOX_IDS,
  SANDBOX_PLACEMENT,
  type SandboxPlacement,
  type SandboxProviderEntry,
} from "@repo/sandbox";
import {
  type HostVmCreate,
  type HostVmInfo,
  type HostVmRunAsk,
  hostVmProvider,
} from "@repo/sandbox/provider";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  Clock,
  type Context,
  Duration,
  Effect,
  Option,
  type Redacted,
  Result,
  Schema,
} from "effect";
import { HostedEnvironment } from "../../environment.js";
import { heldUntil } from "../../http/held-read.js";
import { ORGANIZATION_TAG } from "../agent-sandbox-open.js";
import { HOST_UNREACHED } from "./host-unreached.js";

const HOST_PROVIDER = {
  POLL: Duration.millis(250),
  ANSWER_WAIT: Duration.seconds(30),
  CREATE_WAIT: Duration.minutes(5),
  RUN_LIMIT: Duration.minutes(10),
  DEFAULT_VCPUS: 2,
  MIB_PER_VCPU: 2048,
  ROOT: "root",
  FILE_MODE: 0o600,
} as const;

const SAID = {
  OFFLINE: HOST_UNREACHED.OFFLINE,
  NO_ANSWER: HOST_UNREACHED.NO_ANSWER,
  NOT_YET: "the machine cannot do this yet",
  FAILED: "the machine could not do it",
  AMISS: "the machine answered amiss",
  STORE: "the host sandboxes could not be read",
  NO_RING: "the deployment has no key ring to seal a host request under",
  NO_IMAGE: "the deployment has no pinned host image",
  NO_PORTS: "a machine's VM routes no ports",
  TOO_BIG: "a file is over a request's size limit",
  DEVICE_ONLY: "a host sandbox runs only on a device placement",
  UNNAMED: "a host sandbox is named",
} as const;

const isImageDigest = Schema.is(sandboxImageDigestSchema);

const pinnedDigestOf = (pinned: string) => pinned.slice(pinned.lastIndexOf("@") + 1);

type AnswerOf<K extends SandboxRequestKind> = Extract<SandboxAnswer, { readonly kind: K }>;

type RequestOf<K extends SandboxRequestKind> = Extract<SandboxRequest, { readonly kind: K }>;

export interface HostProviderNeeds {
  readonly context: Context.Context<DatabaseServices>;
  readonly keys: Redacted.Redacted | undefined;
  readonly image: Effect.Effect<string, unknown>;
}

function refusedWith(refusal: ProviderRefusal, said: string): ProviderRefused {
  return new ProviderRefused(refusal, said);
}

function unavailable(said: string, retryable = false): ProviderRefused {
  return refusedWith(refused(REFUSAL.UNAVAILABLE, retryable), said);
}

function gone(name: string): ProviderRefused {
  return refusedWith(refused(REFUSAL.GONE), `no host sandbox ${name}`);
}

function answered<K extends SandboxRequestKind>(
  answer: SandboxAnswer,
  kind: K,
): answer is AnswerOf<K> {
  return answer.kind === kind;
}

function sentContents(contents: Uint8Array) {
  return contents.byteLength <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES
    ? { contents }
    : {
        contents: new Uint8Array(zstdCompressSync(contents)),
        encoding: SANDBOX_FILE_ENCODING.ZSTD,
      };
}

function devicePlacementOf(placement: SandboxPlacement): DevicePlacement {
  if (placement.kind !== SANDBOX_PLACEMENT.DEVICE) throw unavailable(SAID.DEVICE_ONLY);

  return placement;
}

function hostChannel({ context, keys }: HostProviderNeeds) {
  const stored = <A, E>(effect: Effect.Effect<A, E, DatabaseServices>) =>
    effect.pipe(
      Effect.provideContext(context),
      Effect.catch(() =>
        Effect.andThen(Effect.logWarning(SAID.STORE), Effect.fail(unavailable(SAID.STORE, true))),
      ),
    );

  const ring: Effect.Effect<KeyRing, ProviderRefused> = Effect.suspend(() => {
    const parsed = keys === undefined ? undefined : parseKeyRing(keys);

    return parsed === undefined || Result.isFailure(parsed)
      ? Effect.fail(unavailable(SAID.NO_RING))
      : Effect.succeed(parsed.success);
  });

  const standing = (userId: string, deviceId: string) =>
    Effect.gen(function* () {
      const machine = yield* stored(hostMachineOf(userId, deviceId));
      const now = yield* Clock.currentTimeMillis;

      if (
        Option.isNone(machine) ||
        !machine.value.runsVms ||
        now - machine.value.lastSeenAt.getTime() > MAC_PRESENCE.FRESH_MS
      ) {
        return yield* Effect.fail(unavailable(SAID.OFFLINE, true));
      }

      return machine.value;
    });

  const asked = <K extends SandboxRequestKind>(
    row: Pick<HostSandboxRow, "name" | "userId" | "deviceId">,
    request: RequestOf<K>,
    wait: Duration.Duration = HOST_PROVIDER.ANSWER_WAIT,
  ): Effect.Effect<AnswerOf<K>, ProviderRefused> => {
    const kind: K = request.kind;

    return Effect.gen(function* () {
      const sealing = yield* ring;
      yield* standing(row.userId, row.deviceId);
      const id = randomUUID();

      const outcome = yield* Effect.gen(function* () {
        const queued = yield* stored(
          queueSandboxRequest(sealing, row.userId, {
            id,
            deviceId: row.deviceId,
            sandboxName: row.name,
            request,
          }),
        );

        if (!queued) return yield* Effect.fail(unavailable(SAID.OFFLINE, true));

        const held = yield* heldUntil(
          stored(takeSandboxRequestOutcome(sealing, row.userId, id)),
          Option.isSome,
          [[TOPIC.ACCOUNT, row.userId]],
          HOST_PROVIDER.POLL,
          wait,
        );

        return Option.flatMap(held, ({ read }) => read);
      }).pipe(Effect.ensuring(Effect.ignore(stored(withdrawSandboxRequest(row.userId, id)))));

      if (Option.isNone(outcome)) return yield* Effect.fail(unavailable(SAID.NO_ANSWER, true));
      const read = outcome.value;

      if (read.outcome === SANDBOX_OUTCOME.UNSUPPORTED)
        return yield* Effect.fail(unavailable(SAID.NOT_YET));

      if (read.outcome === SANDBOX_OUTCOME.FAILED)
        return yield* Effect.fail(unavailable(SAID.FAILED));

      if (!answered(read.answer, kind)) return yield* Effect.fail(unavailable(SAID.AMISS));

      return read.answer;
    }).pipe(Effect.withSpan("web/hostSandboxRequest", { attributes: { kind } }));
  };

  const rowOf = (name: string) =>
    Effect.flatMap(stored(hostSandboxNamed(name)), (row) =>
      Option.isSome(row) && row.value.desiredState !== HOST_SANDBOX_STATE.DELETED
        ? Effect.succeed(row.value)
        : Effect.fail(gone(name)),
    );

  return { stored, standing, asked, rowOf };
}

function hostProviderFor(placement: DevicePlacement, needs: HostProviderNeeds) {
  const { stored, standing, asked, rowOf } = hostChannel(needs);
  const run = Effect.runPromiseWith(needs.context);

  const promised = <A>(effect: Effect.Effect<A, ProviderRefused, DatabaseServices>) =>
    run(Effect.result(effect)).then((read) =>
      Result.isSuccess(read) ? read.success : Promise.reject(read.failure),
    );

  const created = (name: string, ask: HostVmCreate) =>
    Effect.gen(function* () {
      const image = pinnedDigestOf(
        yield* Effect.mapError(needs.image, () => unavailable(SAID.NO_IMAGE)),
      );

      if (!isImageDigest(image)) return yield* Effect.fail(unavailable(SAID.NO_IMAGE));
      const machine = yield* standing(placement.userId, placement.deviceId);
      const vcpus = ask.vcpus ?? HOST_PROVIDER.DEFAULT_VCPUS;
      const now = new Date(yield* Clock.currentTimeMillis);

      const row: HostSandboxRow = {
        name,
        userId: placement.userId,
        deviceId: placement.deviceId,
        organizationId: ask.tags[ORGANIZATION_TAG] ?? null,
        kind: HOST_SANDBOX_KIND.AGENT,
        tags: ask.tags,
        imageDigest: image,
        arch: machine.arch,
        desiredState: HOST_SANDBOX_STATE.RUNNING,
        lastUsedAt: now,
        startedAt: now,
      };

      if (!(yield* stored(recordHostSandbox(row)))) {
        return yield* Effect.fail(refusedWith(refused(REFUSAL.NAME_TAKEN), "the name is taken"));
      }

      yield* asked(
        row,
        {
          kind: SANDBOX_REQUEST_KIND.CREATE,
          args: {
            image,
            vcpus,
            memoryMib: vcpus * HOST_PROVIDER.MIB_PER_VCPU,
            user: AGENT_USER,
            homeFolders: AGENT_HOME_FOLDERS,
            tags: ask.tags,
            branchable: false,
          },
        },
        HOST_PROVIDER.CREATE_WAIT,
      ).pipe(
        Effect.flatMap((made) => stored(recordHostSandboxArch(name, made.arch))),
        Effect.tapError(() =>
          Effect.ignore(
            Effect.andThen(
              stored(markHostSandboxWanted(name, HOST_SANDBOX_STATE.DELETED)),
              asked(row, { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} }),
            ),
          ),
        ),
      );
    });

  const infoOf = (name: string) =>
    Effect.gen(function* () {
      const row = yield* rowOf(name);
      const read = yield* asked(row, { kind: SANDBOX_REQUEST_KIND.GET, args: {} });

      if (read.state === SANDBOX_VM_STATE.MISSING) return yield* Effect.fail(gone(name));

      return {
        running: read.state === SANDBOX_VM_STATE.RUNNING,
        startedAt: row.startedAt,
        tags: row.tags,
      } satisfies HostVmInfo;
    });

  const ran = (name: string, command: string, ask: HostVmRunAsk) =>
    Effect.gen(function* () {
      const row = yield* rowOf(name);

      const limit =
        ask.timeoutMs === undefined
          ? HOST_PROVIDER.RUN_LIMIT
          : Duration.min(Duration.millis(ask.timeoutMs), HOST_PROVIDER.RUN_LIMIT);

      const read = yield* asked(
        row,
        {
          kind: SANDBOX_REQUEST_KIND.RUN,
          args: {
            command: ["sh", "-c", command],
            user: HOST_PROVIDER.ROOT,
            env: {},
            ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
            timeoutMs: Math.max(1, Duration.toMillis(limit)),
          },
        },
        Duration.sum(limit, HOST_PROVIDER.ANSWER_WAIT),
      );

      return { exitCode: read.exitCode, stdout: read.stdout, stderr: read.stderr };
    });

  const written = (name: string, path: string, contents: Uint8Array) =>
    Effect.gen(function* () {
      const row = yield* rowOf(name);

      if (contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILE_DECODED_BYTES) {
        return yield* Effect.fail(unavailable(SAID.TOO_BIG));
      }

      const sent = sentContents(contents);

      if (sent.contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES) {
        return yield* Effect.fail(unavailable(SAID.TOO_BIG));
      }

      yield* asked(row, {
        kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
        args: {
          files: [{ path, ...sent, mode: HOST_PROVIDER.FILE_MODE, owner: HOST_PROVIDER.ROOT }],
        },
      });
    });

  const destroyed = (name: string) =>
    Effect.gen(function* () {
      const row = yield* stored(hostSandboxNamed(name));

      if (Option.isNone(row) || row.value.desiredState === HOST_SANDBOX_STATE.DELETED) return;
      yield* asked(row.value, { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} }).pipe(
        Effect.andThen(stored(markHostSandboxWanted(name, HOST_SANDBOX_STATE.DELETED))),
        Effect.catch(() =>
          Effect.logWarning(
            "a host sandbox's delete did not reach its machine, and is asked again at its next delete",
          ),
        ),
      );
    });

  const paused = (name: string) =>
    Effect.gen(function* () {
      const row = yield* rowOf(name);
      yield* stored(markHostSandboxWanted(row.name, HOST_SANDBOX_STATE.STOPPED));
      yield* asked(row, { kind: SANDBOX_REQUEST_KIND.STOP, args: {} });
    });

  const resumed = (name: string) =>
    Effect.gen(function* () {
      const row = yield* rowOf(name);
      yield* asked(row, { kind: SANDBOX_REQUEST_KIND.START, args: {} });
      yield* stored(markHostSandboxStarted(row.name, new Date(yield* Clock.currentTimeMillis)));
    });

  const holds = (name: string) =>
    Effect.map(
      stored(hostSandboxNamed(name)),
      (row) =>
        Option.isSome(row) &&
        row.value.desiredState !== HOST_SANDBOX_STATE.DELETED &&
        row.value.deviceId === placement.deviceId,
    );

  const names = Effect.map(
    stored(hostSandboxesOnDevice(placement.userId, placement.deviceId)),
    (rows) =>
      rows.filter((row) => row.desiredState !== HOST_SANDBOX_STATE.DELETED).map((row) => row.name),
  );

  return hostVmProvider({
    create: (name, ask) => promised(created(name, ask)),
    holds: (name) => promised(holds(name)),
    names: () => promised(names),
    destroy: (name) => promised(destroyed(name)),
    run: (name, command, ask) => promised(ran(name, command, ask)),
    info: (name) => promised(infoOf(name)),
    pause: (name) => promised(paused(name)),
    resume: (name) => promised(resumed(name)),
    writeFile: (name, path, contents) => promised(written(name, path, contents)),
    unnamed: () => unavailable(SAID.UNNAMED),
    noPorts: () => unavailable(SAID.NO_PORTS),
  });
}

export function hostSandboxEntry(needs: HostProviderNeeds): SandboxProviderEntry {
  return {
    key: SANDBOX_PROVIDER.HOST,
    open: (placement) => hostProviderFor(devicePlacementOf(placement), needs),
    lifetime: undefined,
    ids: SANDBOX_IDS.LABELED,
    vcpus: HOST_PROVIDER.DEFAULT_VCPUS,
    classify: carriedRefusal,
    stateOf: undefined,
    createOptions: { tags: true, restoreEnv: false },
    declared: { ports: [], billed: false },
    putAway: PUT_AWAY.PAUSE,
    arch: (placement) => devicePlacementOf(placement).arch,
    cloudPlaceable: false,
  };
}

export const hostSandboxEntryOf = (image: Effect.Effect<string, unknown>) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<DatabaseServices>();
    const environment = yield* Effect.serviceOption(HostedEnvironment);

    return hostSandboxEntry({
      context,
      keys: Option.getOrUndefined(environment)?.providerKeyEncryptionKeys,
      image,
    });
  });
