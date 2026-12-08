import { randomUUID } from "node:crypto";
import { zstdCompressSync } from "node:zlib";
import { AGENT_USER } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import { devicesNamed } from "@repo/database/models/device-store";
import {
  type HostSandbox as HostSandboxRow,
  hostMachineOf,
  hostSandboxCredentials,
  hostSandboxesTagged,
  hostSandboxNamed,
  keepHostSandboxCredentials,
  markHostSandboxWanted,
  recordHostSandbox,
  recordHostSandboxArch,
  retagHostSandbox,
  touchHostSandbox,
} from "@repo/database/models/host-sandboxes";
import {
  type KeyRing,
  openHostSandboxCredentials,
  parseKeyRing,
  sealHostSandboxCredentials,
} from "@repo/database/models/provider-key-seal";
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
  type SandboxCredentialBinding,
  type SandboxRequest,
  type SandboxRequestKind,
  type SandboxFile as SandboxStepFile,
  sandboxCredentialBindingSchema,
  sandboxImageDigestSchema,
} from "@repo/features/sandbox-request-wire";
import {
  COMMAND_GONE,
  type CommandExit,
  HostSandbox,
  type HostSandboxService,
  type ListedSandbox,
  type NetworkPolicy,
  type OpenedSandbox,
  redactedStderrTail,
  SANDBOX_CALL,
  SANDBOX_STATUS,
  type SandboxCall,
  type SandboxCreate,
  type SandboxError,
  type SandboxFile,
  SandboxGone,
  SandboxNameTaken,
  type SandboxTarget,
  SandboxUnavailable,
} from "@repo/sandbox";
import {
  Clock,
  type Context,
  Duration,
  Effect,
  Layer,
  Option,
  Predicate,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HostedEnvironment } from "../../environment.js";
import { heldUntil } from "../../http/held-read.js";
import { ORGANIZATION_TAG } from "../agent-sandbox-open.js";
import { GITHUB_HOST } from "../sandbox-firewall.js";

const HOST_SANDBOX = {
  POLL: Duration.millis(250),
  ANSWER_WAIT: Duration.seconds(30),
  CREATE_WAIT: Duration.minutes(5),
  RUN_LIMIT: Duration.minutes(10),
  EXIT_WAIT: Duration.seconds(2),
  STDERR_BYTES: 64 * 1024,
  DEFAULT_VCPUS: 2,
  MIB_PER_VCPU: 2048,
} as const;

const HOST_USER = { ROOT: "root", AGENT: AGENT_USER } as const;

const GITHUB_HOSTS: ReadonlySet<string> = new Set(Object.values(GITHUB_HOST));

const CALL_OF_KIND: Record<SandboxRequestKind, SandboxCall> = {
  [SANDBOX_REQUEST_KIND.CREATE]: SANDBOX_CALL.CREATE,
  [SANDBOX_REQUEST_KIND.START]: SANDBOX_CALL.GET_OR_CREATE,
  [SANDBOX_REQUEST_KIND.STOP]: SANDBOX_CALL.STOP,
  [SANDBOX_REQUEST_KIND.DELETE]: SANDBOX_CALL.DELETE,
  [SANDBOX_REQUEST_KIND.GET]: SANDBOX_CALL.GET,
  [SANDBOX_REQUEST_KIND.RUN]: SANDBOX_CALL.RUN,
  [SANDBOX_REQUEST_KIND.START_COMMAND]: SANDBOX_CALL.CMD,
  [SANDBOX_REQUEST_KIND.WRITE_STDIN]: SANDBOX_CALL.STDIN,
  [SANDBOX_REQUEST_KIND.COMMAND_EXIT]: SANDBOX_CALL.CMD,
  [SANDBOX_REQUEST_KIND.STDERR_TAIL]: SANDBOX_CALL.LOGS,
  [SANDBOX_REQUEST_KIND.KILL]: SANDBOX_CALL.KILL,
  [SANDBOX_REQUEST_KIND.WRITE_FILES]: SANDBOX_CALL.FS_WRITE,
  [SANDBOX_REQUEST_KIND.SET_CREDENTIALS]: SANDBOX_CALL.NETWORK_POLICY,
  [SANDBOX_REQUEST_KIND.SET_BRANCH_POINT]: SANDBOX_CALL.SNAPSHOT,
  [SANDBOX_REQUEST_KIND.REPORT]: SANDBOX_CALL.LIST,
  [SANDBOX_REQUEST_KIND.BATCH]: SANDBOX_CALL.CMD,
};

const MACHINE_FAILED = "the machine could not do it";

const BindingsJson = Schema.fromJsonString(Schema.Array(sandboxCredentialBindingSchema));

const encodeBindings = Schema.encodeSync(BindingsJson);

const decodeBindings = Schema.decodeUnknownResult(BindingsJson);

const isImageDigest = Schema.is(sandboxImageDigestSchema);

type AnswerOf<K extends SandboxRequestKind> = Extract<SandboxAnswer, { readonly kind: K }>;

type RequestOf<K extends SandboxRequestKind> = Extract<SandboxRequest, { readonly kind: K }>;

function answered<K extends SandboxRequestKind>(
  answer: SandboxAnswer,
  kind: K,
): answer is AnswerOf<K> {
  return answer.kind === kind;
}

function nameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

function offline(call: SandboxCall): SandboxUnavailable {
  return new SandboxUnavailable({ call, retryable: true, detail: "the machine is offline" });
}

function refused(call: SandboxCall, detail: string): SandboxUnavailable {
  return new SandboxUnavailable({ call, detail });
}

function listedOf(row: HostSandboxRow): ListedSandbox {
  return {
    name: row.name,
    status:
      row.desiredState === HOST_SANDBOX_STATE.RUNNING
        ? SANDBOX_STATUS.RUNNING
        : SANDBOX_STATUS.STOPPED,
    running: row.name,
    tags: row.tags,
  };
}

function openedOf(row: HostSandboxRow): OpenedSandbox {
  return { ...listedOf(row), status: SANDBOX_STATUS.RUNNING, running: row.name };
}

function commandOf(ask: { readonly command: string; readonly args: readonly string[] }) {
  return [ask.command, ...ask.args];
}

function cwdOf(cwd: string | undefined) {
  return cwd === undefined ? {} : { cwd };
}

type SentFile = SandboxStepFile;

function sentFile(file: SandboxFile): SentFile {
  const raw = { path: file.path, contents: file.contents, mode: file.mode, owner: HOST_USER.AGENT };

  if (file.contents.byteLength <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES) return raw;

  return {
    ...raw,
    contents: new Uint8Array(zstdCompressSync(file.contents)),
    encoding: SANDBOX_FILE_ENCODING.ZSTD,
  };
}

function filesBatches(files: readonly SentFile[]): readonly (readonly SentFile[])[] {
  const batches: SentFile[][] = [];
  let bytes = 0;

  for (const file of files) {
    const batch = batches.at(-1);

    if (
      batch === undefined ||
      bytes + file.contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES
    ) {
      batches.push([file]);
      bytes = file.contents.byteLength;
    } else {
      batch.push(file);
      bytes += file.contents.byteLength;
    }
  }

  return batches;
}

function bindingsOfRule(
  host: string,
  rule: NetworkPolicy["hosts"][string][number],
): Result.Result<readonly SandboxCredentialBinding[], string> {
  const matched = Object.entries(rule.headers ?? {});
  const set = Object.entries(rule.set);
  const githubSet = GITHUB_HOSTS.has(host) && matched.length === 0;

  if (rule.path !== undefined && !githubSet && matched.length === 0) {
    return Result.fail(`a rule on ${host} is limited to a path`);
  }

  if (matched.length === 0) {
    return Result.succeed(set.map(([header, value]) => ({ host, header, value })));
  }

  const [only] = matched;
  const [swapped] = set;

  if (
    matched.length !== 1 ||
    set.length !== 1 ||
    only === undefined ||
    swapped === undefined ||
    only[0].toLowerCase() !== swapped[0].toLowerCase()
  ) {
    return Result.fail(`a rule on ${host} matches what a binding cannot`);
  }

  return Result.succeed([{ host, header: swapped[0], placeholder: only[1], value: swapped[1] }]);
}

function bindingsOf(
  policy: NetworkPolicy,
): Result.Result<readonly SandboxCredentialBinding[], string> {
  const bound = new Map<string, Map<string, SandboxCredentialBinding>>();

  for (const [host, rules] of Object.entries(policy.hosts)) {
    const onHost = bound.get(host) ?? new Map<string, SandboxCredentialBinding>();
    bound.set(host, onHost);

    for (const rule of rules) {
      const read = bindingsOfRule(host, rule);

      if (Result.isFailure(read)) return read;

      for (const binding of read.success) {
        const header = binding.header.toLowerCase();
        const standing = onHost.get(header);

        if (standing === undefined) {
          onHost.set(header, binding);
        } else if (
          standing.value !== binding.value ||
          standing.placeholder !== binding.placeholder
        ) {
          return Result.fail(`a second value for ${header} on ${host}`);
        }
      }
    }
  }

  return Result.succeed([...bound.values()].flatMap((onHost) => [...onHost.values()]));
}

function hostSandboxOver(
  context: Context.Context<DatabaseServices>,
  keys: Redacted.Redacted | undefined,
): HostSandboxService {
  const stored = <A, E>(call: SandboxCall, effect: Effect.Effect<A, E, DatabaseServices>) =>
    effect.pipe(
      Effect.provideContext(context),
      Effect.catch(() =>
        Effect.andThen(
          Effect.logWarning("the host sandboxes could not be read"),
          Effect.fail(
            new SandboxUnavailable({
              call,
              retryable: true,
              detail: "the host sandboxes could not be read",
            }),
          ),
        ),
      ),
    );

  const ringOf = (call: SandboxCall): Effect.Effect<KeyRing, SandboxUnavailable> => {
    const parsed = keys === undefined ? undefined : parseKeyRing(keys);

    return parsed === undefined || Result.isFailure(parsed)
      ? Effect.fail(refused(call, "the deployment has no key ring to seal a host request under"))
      : Effect.succeed(parsed.success);
  };

  const rowOf = (name: string, call: SandboxCall) =>
    Effect.flatMap(stored(call, hostSandboxNamed(name)), (row) =>
      Option.isSome(row) && row.value.desiredState !== HOST_SANDBOX_STATE.DELETED
        ? Effect.succeed(row.value)
        : Effect.fail(new SandboxGone({ call })),
    );

  const standing = (userId: string, deviceId: string, call: SandboxCall) =>
    Effect.gen(function* () {
      const machine = yield* stored(call, hostMachineOf(userId, deviceId));
      const now = yield* Clock.currentTimeMillis;

      if (
        Option.isNone(machine) ||
        !machine.value.runsVms ||
        now - machine.value.lastSeenAt.getTime() > MAC_PRESENCE.FRESH_MS
      ) {
        return yield* offline(call);
      }

      return machine.value;
    });

  const asked = <K extends SandboxRequestKind>(
    row: Pick<HostSandboxRow, "name" | "userId" | "deviceId">,
    request: RequestOf<K>,
    wait: Duration.Duration = HOST_SANDBOX.ANSWER_WAIT,
  ): Effect.Effect<AnswerOf<K>, SandboxError> => {
    const kind: K = request.kind;
    const call = CALL_OF_KIND[kind];

    return Effect.gen(function* () {
      const ring = yield* ringOf(call);
      yield* standing(row.userId, row.deviceId, call);
      const id = randomUUID();

      const outcome = yield* Effect.gen(function* () {
        const queued = yield* stored(
          call,
          queueSandboxRequest(ring, row.userId, {
            id,
            deviceId: row.deviceId,
            sandboxName: row.name,
            request,
          }),
        );

        if (!queued) return yield* offline(call);

        const held = yield* heldUntil(
          stored(call, takeSandboxRequestOutcome(ring, row.userId, id)),
          Option.isSome,
          [[TOPIC.ACCOUNT, row.userId]],
          HOST_SANDBOX.POLL,
          wait,
        );

        return Option.flatMap(held, ({ read }) => read);
      }).pipe(Effect.ensuring(Effect.ignore(stored(call, withdrawSandboxRequest(row.userId, id)))));

      if (Option.isNone(outcome)) {
        return yield* new SandboxUnavailable({
          call,
          retryable: true,
          detail: "the machine did not answer in time",
        });
      }

      const read = outcome.value;

      if (read.outcome === SANDBOX_OUTCOME.UNSUPPORTED) {
        return yield* refused(call, "the machine cannot do this yet");
      }

      if (read.outcome === SANDBOX_OUTCOME.FAILED) {
        return yield* refused(call, MACHINE_FAILED);
      }

      if (!answered(read.answer, kind)) return yield* refused(call, "the machine answered amiss");

      return read.answer;
    }).pipe(
      Effect.withSpan("web/hostSandboxRequest", {
        attributes: { kind, sandbox: row.name },
      }),
    );
  };

  const keptBindings = (row: HostSandboxRow) =>
    Effect.gen(function* () {
      const call = SANDBOX_CALL.NETWORK_POLICY;
      const column = yield* stored(call, hostSandboxCredentials(row.name));

      if (Option.isNone(column)) return Option.none<readonly SandboxCredentialBinding[]>();
      const opened = openHostSandboxCredentials(yield* ringOf(call), row, column.value);
      const read = Result.flatMap(opened, (plain) => decodeBindings(Redacted.value(plain)));

      if (Result.isSuccess(read)) return Option.some(read.success);

      yield* Effect.logWarning(
        "a host sandbox's kept credentials would not open, and are sent as none",
      );

      return Option.none<readonly SandboxCredentialBinding[]>();
    });

  const credentialsSent = (
    row: HostSandboxRow,
    kept: Option.Option<readonly SandboxCredentialBinding[]>,
  ) =>
    Option.isNone(kept)
      ? Effect.void
      : Effect.asVoid(
          asked(row, {
            kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
            args: { bindings: kept.value },
          }),
        );

  const credentialsResent = (row: HostSandboxRow) =>
    Effect.flatMap(keptBindings(row), (kept) => credentialsSent(row, kept));

  const resume = (name: string) =>
    Effect.gen(function* () {
      const row = yield* rowOf(name, SANDBOX_CALL.GET_OR_CREATE);
      yield* stored(
        SANDBOX_CALL.GET_OR_CREATE,
        markHostSandboxWanted(name, HOST_SANDBOX_STATE.RUNNING),
      );
      yield* asked(row, { kind: SANDBOX_REQUEST_KIND.START, args: {} });
      yield* credentialsResent(row);

      return openedOf(row);
    });

  const ownerOfDevice = (deviceId: string) =>
    Effect.flatMap(stored(SANDBOX_CALL.CREATE, devicesNamed([deviceId])), (named) => {
      const found = named.get(deviceId);

      return found === undefined
        ? Effect.fail(offline(SANDBOX_CALL.CREATE))
        : Effect.succeed(found.userId);
    });

  const create = (ask: SandboxCreate) =>
    Effect.gen(function* () {
      const call = SANDBOX_CALL.CREATE;
      const { device } = ask;
      const image = "image" in ask.from ? ask.from.image : undefined;
      const organizationId = ask.tags[ORGANIZATION_TAG];

      if (device === undefined) return yield* refused(call, "a host sandbox names its machine");

      if (image === undefined || !isImageDigest(image)) {
        return yield* refused(call, "a host sandbox boots a pinned image digest");
      }

      if (organizationId === undefined) {
        return yield* refused(call, "a host sandbox names its workspace");
      }

      const userId = yield* ownerOfDevice(device);
      const machine = yield* standing(userId, device, call);
      const vcpus = ask.vcpus ?? HOST_SANDBOX.DEFAULT_VCPUS;

      const row: HostSandboxRow = {
        name: ask.name,
        userId,
        deviceId: device,
        organizationId,
        kind: HOST_SANDBOX_KIND.AGENT,
        tags: ask.tags,
        imageDigest: image,
        arch: machine.arch,
        desiredState: HOST_SANDBOX_STATE.RUNNING,
        lastUsedAt: new Date(yield* Clock.currentTimeMillis),
      };

      if (!(yield* stored(call, recordHostSandbox(row))))
        return yield* new SandboxNameTaken({ call });

      const kept = yield* keptBindings(row);

      const made = yield* asked(
        row,
        {
          kind: SANDBOX_REQUEST_KIND.CREATE,
          args: {
            image,
            vcpus,
            memoryMib: vcpus * HOST_SANDBOX.MIB_PER_VCPU,
            user: ask.user?.name ?? AGENT_USER,
            homeFolders: [...(ask.user?.homeFolders ?? [])],
            credentialBindings: Option.match(kept, {
              onNone: () => [],
              onSome: (bindings) => bindings.map(({ host, header }) => ({ host, header })),
            }),
            tags: { ...ask.tags },
            branchable: false,
          },
        },
        HOST_SANDBOX.CREATE_WAIT,
      ).pipe(
        Effect.onError(() =>
          Effect.ignore(stored(call, markHostSandboxWanted(row.name, HOST_SANDBOX_STATE.DELETED))),
        ),
      );

      yield* stored(call, recordHostSandboxArch(row.name, made.arch));
      yield* credentialsSent(row, kept);

      return { ...openedOf(row), vcpus };
    });

  const deleted = (name: string) =>
    Effect.gen(function* () {
      const call = SANDBOX_CALL.DELETE;
      const row = yield* stored(call, hostSandboxNamed(name));

      if (Option.isNone(row) || row.value.desiredState === HOST_SANDBOX_STATE.DELETED) return;
      yield* stored(call, markHostSandboxWanted(name, HOST_SANDBOX_STATE.DELETED));
      yield* asked(row.value, { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} }).pipe(
        Effect.catch(() =>
          Effect.logWarning(
            "a host sandbox's delete did not reach its machine, and stands as wanted",
          ),
        ),
      );
    });

  const on = <A>(
    target: SandboxTarget,
    call: SandboxCall,
    use: (row: HostSandboxRow) => Effect.Effect<A, SandboxError>,
  ) => Effect.flatMap(rowOf(nameOf(target), call), use);

  return {
    listTagged: (tag, value) =>
      Effect.map(stored(SANDBOX_CALL.LIST, hostSandboxesTagged(tag, value)), (rows) =>
        rows.map(listedOf),
      ),
    get: (name) =>
      Effect.gen(function* () {
        const row = yield* stored(SANDBOX_CALL.GET, hostSandboxNamed(name));

        if (Option.isNone(row) || row.value.desiredState === HOST_SANDBOX_STATE.DELETED) {
          return undefined;
        }

        const read = yield* asked(row.value, { kind: SANDBOX_REQUEST_KIND.GET, args: {} });

        if (read.state === SANDBOX_VM_STATE.MISSING) return undefined;

        return {
          ...listedOf(row.value),
          status:
            read.state === SANDBOX_VM_STATE.RUNNING
              ? SANDBOX_STATUS.RUNNING
              : SANDBOX_STATUS.STOPPED,
        };
      }),
    driveStands: () => Effect.succeed(false),
    ownDriveStands: () => Effect.succeed(false),
    resume,
    create,
    getOrCreate: (ask, onCreate) =>
      Effect.gen(function* () {
        const row = yield* stored(SANDBOX_CALL.GET_OR_CREATE, hostSandboxNamed(ask.name));

        if (Option.isSome(row) && row.value.desiredState !== HOST_SANDBOX_STATE.DELETED) {
          const held = yield* asked(row.value, { kind: SANDBOX_REQUEST_KIND.GET, args: {} });

          if (held.state !== SANDBOX_VM_STATE.MISSING) return yield* resume(ask.name);
          yield* stored(
            SANDBOX_CALL.GET_OR_CREATE,
            markHostSandboxWanted(ask.name, HOST_SANDBOX_STATE.DELETED),
          );
        }

        const made = yield* create(ask);

        if (onCreate !== undefined) {
          yield* Effect.tryPromise({
            try: () => onCreate({ ...made, driveKept: false }),
            catch: () => refused(SANDBOX_CALL.GET_OR_CREATE, "the sandbox's first use failed"),
          }).pipe(Effect.tapError(() => deleted(ask.name)));
        }

        return made;
      }),
    delete: deleted,
    deleteDrive: () => Effect.void,
    stop: (target) =>
      on(target, SANDBOX_CALL.STOP, (row) =>
        Effect.andThen(
          stored(SANDBOX_CALL.STOP, markHostSandboxWanted(row.name, HOST_SANDBOX_STATE.STOPPED)),
          Effect.asVoid(asked(row, { kind: SANDBOX_REQUEST_KIND.STOP, args: {} })),
        ),
      ),
    updateTags: (name, tags) => stored(SANDBOX_CALL.TAGS, retagHostSandbox(name, tags)),
    run: (target, ask) =>
      on(target, SANDBOX_CALL.RUN, (row) =>
        Effect.map(
          asked(
            row,
            {
              kind: SANDBOX_REQUEST_KIND.RUN,
              args: {
                command: commandOf(ask),
                user: HOST_USER.ROOT,
                env: { ...ask.env },
                ...cwdOf(ask.cwd),
                timeoutMs: Duration.toMillis(HOST_SANDBOX.RUN_LIMIT),
              },
            },
            Duration.sum(HOST_SANDBOX.RUN_LIMIT, HOST_SANDBOX.ANSWER_WAIT),
          ),
          ({ exitCode, stdout, stderr }) => ({ exitCode, stdout, stderr }),
        ),
      ),
    start: (target, ask) =>
      on(target, SANDBOX_CALL.CMD, (row) => {
        const commandId = randomUUID();

        return Effect.as(
          asked(row, {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: {
              commandId,
              command: commandOf(ask),
              user: "user" in ask ? ask.user : ask.sudo ? HOST_USER.ROOT : HOST_USER.AGENT,
              env: { ...ask.env },
              ...cwdOf(ask.cwd),
            },
          }),
          commandId,
        );
      }),
    writeStdin: (target, commandId, text) =>
      on(target, SANDBOX_CALL.STDIN, (row) =>
        Effect.asVoid(
          asked(row, {
            kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
            args: { commandId, writeId: randomUUID(), data: new TextEncoder().encode(text) },
          }),
        ),
      ),
    commandExit: (target, commandId, within = HOST_SANDBOX.EXIT_WAIT) =>
      on(target, SANDBOX_CALL.CMD, (row) =>
        Effect.map(
          asked(
            row,
            {
              kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
              args: { commandId, waitMs: Duration.toMillis(within) },
            },
            Duration.sum(within, HOST_SANDBOX.ANSWER_WAIT),
          ),
          ({ exitCode }): CommandExit => exitCode,
        ).pipe(
          Effect.catchTag("SandboxUnavailable", (failure) =>
            failure.detail === MACHINE_FAILED
              ? Effect.succeed<CommandExit>(COMMAND_GONE)
              : Effect.fail(failure),
          ),
        ),
      ),
    commandStderrTail: (target, commandId, secrets = []) =>
      on(target, SANDBOX_CALL.LOGS, (row) =>
        Effect.map(
          asked(row, {
            kind: SANDBOX_REQUEST_KIND.STDERR_TAIL,
            args: { commandId, maxBytes: HOST_SANDBOX.STDERR_BYTES },
          }),
          ({ stderr }) => (stderr === "" ? undefined : redactedStderrTail(stderr, secrets)),
        ),
      ),
    kill: (target, commandId) =>
      on(target, SANDBOX_CALL.KILL, (row) =>
        Effect.asVoid(asked(row, { kind: SANDBOX_REQUEST_KIND.KILL, args: { commandId } })),
      ),
    writeFiles: (target, files) =>
      on(target, SANDBOX_CALL.FS_WRITE, (row) => {
        const sent = files.map(sentFile);

        return sent.some(
          (file) => file.contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES,
        ) ||
          files.some(
            (file) => file.contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILE_DECODED_BYTES,
          )
          ? Effect.fail(refused(SANDBOX_CALL.FS_WRITE, "a file is over a request's size limit"))
          : Effect.forEach(
              filesBatches(sent),
              (batch) =>
                asked(row, { kind: SANDBOX_REQUEST_KIND.WRITE_FILES, args: { files: batch } }),
              { discard: true },
            );
      }),
    updateNetworkPolicy: (target, policy) =>
      on(target, SANDBOX_CALL.NETWORK_POLICY, (row) =>
        Effect.gen(function* () {
          const call = SANDBOX_CALL.NETWORK_POLICY;
          const bindings = bindingsOf(policy);

          if (Result.isFailure(bindings)) return yield* refused(call, bindings.failure);

          const sealed = sealHostSandboxCredentials(
            yield* ringOf(call),
            row,
            Redacted.make(encodeBindings(bindings.success)),
          );

          yield* stored(call, keepHostSandboxCredentials(row.name, sealed));
          yield* asked(row, {
            kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
            args: { bindings: bindings.success },
          });
        }),
      ),
    touch: (name) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        stored(SANDBOX_CALL.TOUCH, touchHostSandbox(name, new Date(now))),
      ),
  };
}

export const hostSandboxLayer: Layer.Layer<HostSandbox, never, DatabaseServices> = Layer.effect(
  HostSandbox,
  Effect.gen(function* () {
    const environment = yield* Effect.serviceOption(HostedEnvironment);

    return hostSandboxOver(
      yield* Effect.context<DatabaseServices>(),
      Option.getOrUndefined(environment)?.providerKeyEncryptionKeys,
    );
  }),
);
