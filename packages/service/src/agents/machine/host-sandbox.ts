import { randomUUID } from "node:crypto";
import { zstdCompressSync } from "node:zlib";
import { AGENT_USER, CODEX_PIN } from "@repo/agent-runner/pins";
import { type DatabaseServices, inTransaction, type StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import {
  beginHostSandboxRun,
  claimIdleHostSandbox,
  type HostSandbox as HostSandboxRow,
  hostAgentOf,
  hostMachineOf,
  hostSandboxNamed,
  idleHostSandboxes,
  lockedHostSandboxRun,
  markHostSandboxRunning,
  markHostSandboxStarted,
  markHostSandboxStoppedInRun,
  markHostSandboxUsed,
  markHostSandboxWanted,
  recordHostSandbox,
  recordHostSandboxArch,
  refreshHostSandboxSession,
  reopenHostSandboxIdleClaim,
} from "@repo/database/models/host-sandboxes";
import { hostRemoved } from "@repo/database/models/host-store";
import { hostWorkspaceSeed } from "@repo/database/models/host-workspace-seeds";
import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  queueSandboxRequest,
  takeSandboxRequestOutcome,
  withdrawSandboxRequest,
  withdrawWaitingSandboxRequests,
} from "@repo/database/models/sandbox-request-store";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { TOPIC } from "@repo/database/sync/notification";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { DEVICE_VMS_UNAVAILABLE_WHY } from "@repo/features/device-agent-wire";
import {
  SANDBOX_FAILURE_CODE,
  SANDBOX_FILE_ENCODING,
  SANDBOX_IMAGE_REPOSITORY,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_BOUNDS,
  SANDBOX_REQUEST_KIND,
  type SandboxAnswer,
  type SandboxOutcome,
  type SandboxRequest,
  type SandboxFile as SandboxRequestFile,
  type SandboxRequestKind,
} from "@repo/features/sandbox-request-wire";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import {
  COMMAND_GONE,
  type CommandExit,
  type ListedSandbox,
  type NetworkPolicy,
  type OpenedSandbox,
  PUT_AWAY,
  redactedTail,
  SANDBOX_CALL,
  SANDBOX_CAPABILITY,
  SANDBOX_GIT_CREDENTIAL,
  SANDBOX_IDS,
  SANDBOX_LEASE_TTL,
  SANDBOX_PORT_AUTH,
  SANDBOX_STATUS,
  type SandboxCall,
  type SandboxCapability,
  type SandboxCreate,
  type SandboxError,
  type SandboxFile,
  type SandboxGetOrCreate,
  SandboxGone,
  type SandboxGotOrCreated,
  SandboxNameTaken,
  SandboxRegistry,
  type SandboxService,
  type SandboxServiceEntry,
  type SandboxTarget,
  SandboxUnavailable,
  SandboxUnsupported,
  sandboxNameOf,
  type TouchBound,
} from "@repo/sandbox";
import { DEVICE_ARCH, SANDBOX_PROVIDER } from "@repo/wire";
import {
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Predicate,
  type Redacted,
  Result,
} from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckAnswer,
  type DueCheckHandler,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import { HostedEnvironment } from "../../environment.js";
import { afterResponse } from "../../http/after-response.js";
import { heldUntil } from "../../http/held-read.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { AGENT_TAG, ORGANIZATION_TAG } from "../agent-sandbox-open.js";
import { holdingRunnerIfFree } from "../coder-host/runner-lease.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  hostVmAnswer,
  isGone,
  PROVIDER_ANSWER,
  type ProviderAnswer,
  SANDBOX_KNOWN,
  type SandboxState,
  STORED_HOST_SANDBOX,
  sandboxState,
} from "./sandbox-state.js";

const HOST_SANDBOX = {
  POLL: Duration.millis(250),
  ANSWER_WAIT: Duration.seconds(30),
  CREATE_WAIT: Duration.sum(
    Duration.millis(SANDBOX_REQUEST_BOUNDS.CREATE_DEADLINE_MS),
    Duration.minutes(1),
  ),
  RUN_LIMIT: Duration.minutes(10),
  PUBLISH_WAIT: Duration.minutes(12),
  EXIT_WAIT: Duration.seconds(2),
  DEFAULT_VCPUS: SANDBOX_SIZE.VCPUS,
  MIB_PER_VCPU: SANDBOX_SIZE.MEMORY_GB_PER_VCPU * 1024,
  ROOT: "root",
  STDERR_BYTES: 64 * 1024,
  STDERR_TAIL_CHARS: 600,
} as const;

const SAID = {
  OFFLINE: "the machine is offline",
  NO_ANSWER: "the machine did not answer in time",
  NOT_YET: "the machine cannot do this yet",
  IMAGE_DOWNLOADING: "the machine is still downloading the agent image",
  FAILED: "the machine could not do it",
  AMISS: "the machine answered amiss",
  STORE: "the host sandboxes could not be read",
  NO_RING: "the deployment has no key ring to seal a host request under",
  NO_IMAGE: "the deployment has no pinned host image",
  NO_AGENT: "a host sandbox is made only for a live host agent",
  TOO_BIG: "a file is over a request's size limit",
  CREATING: "the machine may still be making this sandbox",
  NO_VMS: "VMs unavailable on this Mac",
  REMOVED: "the machine was removed from its account",
} as const;

export const HOST_SANDBOX_IDLE = SANDBOX_LEASE_TTL;

const READ_EXIT = { NO_FILE: 3 } as const;

const READ_SCRIPT = [
  "set -o pipefail",
  `[ -f "$1" ] && [ -r "$1" ] || exit ${READ_EXIT.NO_FILE}`,
  `head -c "$2" -- "$1" | base64 | tr -d '\\n'`,
].join("\n");

const IDLE_MS = Duration.toMillis(HOST_SANDBOX_IDLE);

const IDLE_SWEEP = { BATCH: 50, CONCURRENCY: 8 } as const;

type StillWanted = Effect.Effect<boolean, StoreFailure, DatabaseServices>;

const QUEUED = { WAITING: "waiting", OFFLINE: "offline", SUPERSEDED: "superseded" } as const;

const SUPERSEDED_BY_WAKE: readonly SandboxRequestKind[] = [
  SANDBOX_REQUEST_KIND.PAUSE,
  SANDBOX_REQUEST_KIND.STOP,
];

const RESUME_SETTLE = {
  WINDOW: Duration.minutes(1),
  DELAYS: [
    Duration.millis(500),
    Duration.seconds(1),
    Duration.seconds(2),
    Duration.seconds(3),
    Duration.seconds(4),
  ],
  REASON: "machine is not running and autoStart is false",
} as const;

const SETTLING_KINDS: ReadonlySet<SandboxRequestKind> = new Set([
  SANDBOX_REQUEST_KIND.RUN,
  SANDBOX_REQUEST_KIND.START_COMMAND,
  SANDBOX_REQUEST_KIND.WRITE_FILES,
]);

const IMAGE_DIGEST = /^sha256:[0-9a-f]{64}$/u;

const PLACEHOLDER_DIGEST = `sha256:${"0".repeat(64)}`;

const AGENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

const DEFAULT_USER = { name: AGENT_USER, homeFolders: [CODEX_PIN.HOME] } as const;

type AnswerOf<K extends SandboxRequestKind> = Extract<SandboxAnswer, { readonly kind: K }>;

type RequestOf<K extends SandboxRequestKind> = Extract<SandboxRequest, { readonly kind: K }>;

type RequestRow = Pick<HostSandboxRow, "name" | "userId" | "deviceId"> & {
  readonly startedAt?: Date;
};

const settlingRefusal = (
  kind: SandboxRequestKind,
  row: RequestRow,
  read: Extract<SandboxOutcome, { readonly outcome: typeof SANDBOX_OUTCOME.FAILED }>,
  now: number,
) =>
  SETTLING_KINDS.has(kind) &&
  row.startedAt !== undefined &&
  now - row.startedAt.getTime() <= Duration.toMillis(RESUME_SETTLE.WINDOW) &&
  read.code === SANDBOX_FAILURE_CODE.SMOLVM_REFUSED &&
  read.reason.includes(RESUME_SETTLE.REASON);

type HostOwner = Pick<HostSandboxRow, "userId" | "deviceId" | "organizationId" | "kind">;

type SandboxSeed = NonNullable<RequestOf<typeof SANDBOX_REQUEST_KIND.CREATE>["args"]["seed"]>;

interface SeedBuilderAsk {
  readonly name: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly organizationId: string;
  readonly base: string;
}

export interface HostSandboxNeeds {
  readonly context: Context.Context<DatabaseServices>;
  readonly keys: Redacted.Redacted | undefined;
  readonly image: Effect.Effect<string, unknown>;
}

type HostDriveOrigin = { readonly base: string } | { readonly ownedBy: string };

type HostSandboxDrive =
  | { readonly own: true; readonly at: string }
  | { readonly fork: HostDriveOrigin; readonly at: string }
  | { readonly fill: string; readonly at: string };

interface HostSandboxCreate extends SandboxCreate {
  readonly drive?: HostSandboxDrive;
}

export interface HostSandboxService extends SandboxService {
  readonly pinnedImage: Effect.Effect<Option.Option<string>>;
  readonly create: (ask: HostSandboxCreate) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly ownDriveStands: (name: string) => Effect.Effect<boolean, SandboxError>;
  readonly deleteDrive: (name: string) => Effect.Effect<void, SandboxError>;
  readonly updateNetworkPolicy: (
    target: SandboxTarget,
    policy: NetworkPolicy,
  ) => Effect.Effect<void, SandboxError>;
  readonly seedBuilderOpened: (ask: SeedBuilderAsk) => Effect.Effect<OpenedSandbox, SandboxError>;
  readonly seedPublished: (
    name: string,
    base: string,
  ) => Effect.Effect<number, SandboxUnavailable | SandboxGone>;
  readonly seedDeleted: (
    row: RequestRow,
    base: string,
  ) => Effect.Effect<void, SandboxUnavailable | SandboxGone>;
}

export class HostSandbox extends Context.Service<HostSandbox, HostSandboxService>()(
  "@repo/service/HostSandbox",
) {}

function unavailable(call: SandboxCall, detail: string, retryable = false): SandboxUnavailable {
  return new SandboxUnavailable({ call, detail, retryable });
}

function offline(call: SandboxCall): SandboxUnavailable {
  return new SandboxUnavailable({ call, detail: SAID.OFFLINE, retryable: true, hostOffline: true });
}

function unsupported(call: SandboxCall, capability: SandboxCapability): SandboxUnsupported {
  return new SandboxUnsupported({ call, capability, provider: SANDBOX_PROVIDER.HOST });
}

function answered<K extends SandboxRequestKind>(
  answer: SandboxAnswer,
  kind: K,
): answer is AnswerOf<K> {
  return answer.kind === kind;
}

function seedOf(drive: HostSandboxCreate["drive"]): SandboxSeed | undefined {
  if (drive === undefined || !("fork" in drive) || !("base" in drive.fork)) return undefined;

  return { base: drive.fork.base, mountPath: drive.at };
}

function pinnedDigestOf(file: string): Option.Option<string> {
  const pinned = file.trim();
  const at = pinned.lastIndexOf("@");
  const digest = pinned.slice(at + 1);

  if (pinned.slice(0, at) !== SANDBOX_IMAGE_REPOSITORY) return Option.none();

  return IMAGE_DIGEST.test(digest) && digest !== PLACEHOLDER_DIGEST
    ? Option.some(digest)
    : Option.none();
}

function runningOf(row: HostSandboxRow): string {
  return row.session ?? String(row.startedAt.getTime());
}

const hostState = (row: HostSandboxRow, answer: ProviderAnswer): SandboxState =>
  sandboxState(answer, STORED_HOST_SANDBOX[row.desiredState]);

const stateAfterRefresh = (
  read: HostSandboxRow,
  now: HostSandboxRow,
  state: SandboxState,
): SandboxState =>
  now.desiredState === read.desiredState ? state : hostState(now, PROVIDER_ANSWER.UNREAD);

function listedOf(row: HostSandboxRow, state: SandboxState): ListedSandbox {
  const running = state.kind === SANDBOX_KNOWN.UP;

  return {
    name: row.name,
    status: running ? SANDBOX_STATUS.RUNNING : SANDBOX_STATUS.STOPPED,
    running: running ? runningOf(row) : undefined,
    provider: SANDBOX_PROVIDER.HOST,
  };
}

function openedOf(row: HostSandboxRow): OpenedSandbox {
  return {
    name: row.name,
    status: SANDBOX_STATUS.RUNNING,
    running: runningOf(row),
  };
}

function sentContents(contents: Uint8Array) {
  return contents.byteLength <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES
    ? { contents }
    : {
        contents: new Uint8Array(zstdCompressSync(contents)),
        encoding: SANDBOX_FILE_ENCODING.ZSTD,
      };
}

const CLAIM_TEXT = new TextEncoder();

interface SentFile {
  readonly file: SandboxRequestFile;
  readonly decodedBytes: number;
}

interface WriteBatch {
  readonly files: readonly SandboxRequestFile[];
  readonly sentBytes: number;
  readonly decodedBytes: number;
  readonly claimBytes: number;
}

const EMPTY_BATCH: WriteBatch = { files: [], sentBytes: 0, decodedBytes: 0, claimBytes: 2 };

function claimBytesOfSent(file: SandboxRequestFile): number {
  const { contents, ...rest } = file;

  return (
    CLAIM_TEXT.encode(JSON.stringify({ ...rest, contents: "" })).length +
    4 * Math.ceil(contents.byteLength / 3) +
    1
  );
}

function batchWith(batch: WriteBatch, { file, decodedBytes }: SentFile): WriteBatch {
  return {
    files: [...batch.files, file],
    sentBytes: batch.sentBytes + file.contents.byteLength,
    decodedBytes: batch.decodedBytes + decodedBytes,
    claimBytes: batch.claimBytes + claimBytesOfSent(file),
  };
}

function batchFits(batch: WriteBatch): boolean {
  return (
    batch.files.length <= SANDBOX_REQUEST_BOUNDS.MAX_LISTED &&
    batch.sentBytes <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES &&
    batch.decodedBytes <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_DECODED_BYTES &&
    batch.claimBytes <= SANDBOX_REQUEST_BOUNDS.CLAIM_ARGS_BYTES
  );
}

function writeBatchesOf(sent: readonly SentFile[]): readonly (readonly SandboxRequestFile[])[] {
  const batches: WriteBatch[] = [];
  let open = EMPTY_BATCH;

  for (const each of sent) {
    const grown = batchWith(open, each);

    if (batchFits(grown) || open.files.length === 0) {
      open = grown;
    } else {
      batches.push(open);
      open = batchWith(EMPTY_BATCH, each);
    }
  }

  return [...batches, open].flatMap((batch) => (batch.files.length > 0 ? [batch.files] : []));
}

function requestSecrets(request: SandboxRequest): readonly string[] {
  if ("env" in request.args && request.args.env !== undefined) {
    return Object.values(request.args.env);
  }

  return "files" in request.args
    ? request.args.files.map((file) => new TextDecoder().decode(file.contents).trim())
    : [];
}

function envAs(user: string, env: Readonly<Record<string, string>> | undefined) {
  const home = user === HOST_SANDBOX.ROOT ? "/root" : `/home/${user}`;

  return { HOME: home, ...env };
}

function shellLine(command: string, args: readonly string[]): readonly [string, ...string[]] {
  return [command, ...args];
}

function notYet(call: SandboxCall) {
  return Effect.fail(unavailable(call, SAID.NOT_YET));
}

function surely<A, E, R>(answer: Effect.Effect<Option.Option<A>, E, R>): Effect.Effect<A, E, R> {
  return Effect.flatMap(answer, (each) =>
    Option.isSome(each)
      ? Effect.succeed(each.value)
      : Effect.die("an unconditional host request was superseded"),
  );
}

function idleDueAt(usedAt: Date): number {
  return usedAt.getTime() + IDLE_MS;
}

const idleCheckArmed = (name: string, usedAt: Date) =>
  armDueCheck({ kind: DUE_CHECK_KIND.HOST_VM_IDLE, id: name, dueAt: idleDueAt(usedAt) });

function hostChannel({ context, keys }: HostSandboxNeeds) {
  const stored =
    (call: SandboxCall) =>
    <A, E>(effect: Effect.Effect<A, E, DatabaseServices>) =>
      effect.pipe(
        Effect.provideContext(context),
        Effect.catch(() =>
          Effect.andThen(
            Effect.logWarning(SAID.STORE),
            Effect.fail(unavailable(call, SAID.STORE, true)),
          ),
        ),
      );

  const ring = (call: SandboxCall): Effect.Effect<KeyRing, SandboxUnavailable> =>
    Effect.suspend(() => {
      const parsed = parseKeyRing(keys);

      return Result.isFailure(parsed)
        ? Effect.fail(unavailable(call, SAID.NO_RING))
        : Effect.succeed(parsed.success);
    });

  const standing = (call: SandboxCall, userId: string, deviceId: string) =>
    Effect.gen(function* () {
      const machine = yield* stored(call)(hostMachineOf(userId, deviceId));
      const now = yield* Clock.currentTimeMillis;

      if (
        Option.isNone(machine) &&
        (yield* stored(call)(Effect.flatMap(memberDb(userId), (db) => hostRemoved(db, deviceId))))
      ) {
        return yield* Effect.fail(
          new SandboxUnavailable({
            call,
            detail: SAID.REMOVED,
            retryable: false,
            hostRemoved: true,
          }),
        );
      }

      if (
        Option.isNone(machine) ||
        now - machine.value.lastSeenAt.getTime() > MAC_PRESENCE.FRESH_MS
      ) {
        return yield* Effect.fail(offline(call));
      }

      const { refusesVms, vmsUnavailable } = machine.value;

      if (refusesVms) {
        return yield* Effect.fail(
          unavailable(
            call,
            vmsUnavailable === null
              ? SAID.NO_VMS
              : `${SAID.NO_VMS}: ${DEVICE_VMS_UNAVAILABLE_WHY[vmsUnavailable]}`,
          ),
        );
      }

      if (!machine.value.runsVms) return yield* Effect.fail(offline(call));

      return machine.value;
    });

  const askedWhen = <K extends SandboxRequestKind, A = never>(
    call: SandboxCall,
    row: RequestRow,
    request: RequestOf<K>,
    stillWanted: StillWanted,
    older: Effect.Effect<Option.Option<A>, SandboxUnavailable | SandboxGone>,
    wait: Duration.Duration = HOST_SANDBOX.ANSWER_WAIT,
  ): Effect.Effect<Option.Option<AnswerOf<K> | A>, SandboxUnavailable | SandboxGone> => {
    const kind: K = request.kind;
    const store = stored(call);

    return Effect.gen(function* () {
      const sealing = yield* ring(call);

      for (let attempt = 0; ; attempt += 1) {
        yield* standing(call, row.userId, row.deviceId);
        const id = randomUUID();

        const enqueued = Effect.gen(function* () {
          if (!(yield* stillWanted)) return QUEUED.SUPERSEDED;

          const queued = yield* queueSandboxRequest(sealing, row.userId, {
            id,
            deviceId: row.deviceId,
            sandboxName: row.name,
            request,
          });

          return queued ? QUEUED.WAITING : QUEUED.OFFLINE;
        });

        const outcome = yield* Effect.gen(function* () {
          const queued = yield* store(inTransaction(enqueued));

          if (queued === QUEUED.SUPERSEDED) return Option.none();

          if (queued === QUEUED.OFFLINE) {
            return yield* Effect.fail(offline(call));
          }

          const held = yield* heldUntil(
            store(takeSandboxRequestOutcome(sealing, row.userId, id)),
            Option.isSome,
            [[TOPIC.ACCOUNT, row.userId]],
            HOST_SANDBOX.POLL,
            wait,
          );

          return Option.some(Option.flatMap(held, ({ read }) => read));
        }).pipe(Effect.ensuring(Effect.ignore(store(withdrawSandboxRequest(row.userId, id)))));

        if (Option.isNone(outcome)) return Option.none();

        if (Option.isNone(outcome.value)) {
          return yield* Effect.fail(unavailable(call, SAID.NO_ANSWER, true));
        }

        const read = outcome.value.value;

        if (read.outcome === SANDBOX_OUTCOME.UNSUPPORTED) return yield* older;

        if (read.outcome === SANDBOX_OUTCOME.MISSING) return yield* new SandboxGone({ call });

        if (read.outcome === SANDBOX_OUTCOME.FAILED) {
          if (read.code === SANDBOX_FAILURE_CODE.IMAGE_DOWNLOADING) {
            return yield* new SandboxUnavailable({
              call,
              detail: SAID.IMAGE_DOWNLOADING,
              imageDownloading: true,
            });
          }

          const delay = RESUME_SETTLE.DELAYS[attempt];

          if (
            delay !== undefined &&
            settlingRefusal(kind, row, read, yield* Clock.currentTimeMillis)
          ) {
            yield* Effect.sleep(delay);
            continue;
          }

          yield* Effect.logWarning("a host failed a sandbox request").pipe(
            Effect.annotateLogs({
              call,
              kind,
              reason: redactedTail(
                read.reason,
                requestSecrets(request),
                HOST_SANDBOX.STDERR_TAIL_CHARS,
              ),
            }),
          );

          return yield* Effect.fail(
            unavailable(
              call,
              read.code === undefined ? SAID.FAILED : `${SAID.FAILED} (${read.code})`,
            ),
          );
        }

        if (!answered(read.answer, kind)) return yield* Effect.fail(unavailable(call, SAID.AMISS));

        return Option.some(read.answer);
      }
    }).pipe(Effect.withSpan("web/hostSandboxRequest", { attributes: { kind } }));
  };

  const asked = <K extends SandboxRequestKind>(
    call: SandboxCall,
    row: RequestRow,
    request: RequestOf<K>,
    wait: Duration.Duration = HOST_SANDBOX.ANSWER_WAIT,
  ): Effect.Effect<AnswerOf<K>, SandboxUnavailable | SandboxGone> =>
    surely(askedWhen(call, row, request, Effect.succeed(true), notYet(call), wait));

  const found = (call: SandboxCall, name: string) =>
    Effect.map(stored(call)(hostSandboxNamed(name)), (row) =>
      Option.filter(row, (each) => each.desiredState !== HOST_SANDBOX_STATE.DELETED),
    );

  const held = (target: SandboxTarget) => (row: HostSandboxRow) =>
    Predicate.isString(target) || target.running === runningOf(row);

  const foundTarget = (call: SandboxCall, target: SandboxTarget) =>
    Effect.map(found(call, sandboxNameOf(target)), Option.filter(held(target)));

  const targetRow = (call: SandboxCall, target: SandboxTarget) =>
    Effect.flatMap(foundTarget(call, target), (row) =>
      Option.isSome(row) ? Effect.succeed(row.value) : Effect.fail(new SandboxGone({ call })),
    );

  const rowOf = (call: SandboxCall, name: string) =>
    Effect.flatMap(found(call, name), (row) =>
      Option.isSome(row) ? Effect.succeed(row.value) : Effect.fail(new SandboxGone({ call })),
    );

  return { stored, ring, standing, asked, askedWhen, found, rowOf, foundTarget, targetRow };
}

export function hostSandboxOf(needs: HostSandboxNeeds): HostSandboxService {
  const { stored, ring, standing, asked, askedWhen, found, rowOf, foundTarget, targetRow } =
    hostChannel(needs);

  const pinnedImage = Effect.map(Effect.option(needs.image), Option.flatMap(pinnedDigestOf));

  const startedAs = (
    call: SandboxCall,
    row: HostSandboxRow,
    at: Date,
    session: string | undefined,
  ) =>
    Effect.gen(function* () {
      const now = session ?? null;

      if (yield* stored(call)(markHostSandboxStarted(row.name, at, now))) {
        yield* stored(call)(idleCheckArmed(row.name, at));
      }

      return {
        ...row,
        desiredState: HOST_SANDBOX_STATE.RUNNING,
        startedAt: at,
        lastUsedAt: at,
        session: now,
      };
    });

  const started = (call: SandboxCall, row: HostSandboxRow) =>
    Effect.gen(function* () {
      const at = new Date(yield* Clock.currentTimeMillis);

      const superseding = Effect.gen(function* () {
        yield* lockedHostSandboxRun(row.name);

        const withdrawn = yield* withdrawWaitingSandboxRequests(
          row.userId,
          row.deviceId,
          row.name,
          SUPERSEDED_BY_WAKE,
        );

        yield* beginHostSandboxRun(row.name, at);

        if (withdrawn.length > 0) {
          yield* markHostSandboxWanted(row.name, HOST_SANDBOX_STATE.RUNNING);
        }

        return true;
      });

      const woke = yield* surely(
        askedWhen(
          call,
          row,
          { kind: SANDBOX_REQUEST_KIND.START, args: {} },
          superseding,
          notYet(call),
        ),
      );

      return yield* startedAs(call, row, at, woke.session);
    });

  const refreshed = (call: SandboxCall, row: HostSandboxRow, session: string | undefined) =>
    Effect.gen(function* () {
      if (session === undefined || row.session === null || session === row.session) {
        return Option.some(row);
      }

      if (yield* stored(call)(refreshHostSandboxSession(row.name, row.session, session))) {
        return Option.some({ ...row, session });
      }

      return yield* found(call, row.name);
    });

  const halted = (call: SandboxCall, row: HostSandboxRow, when: StillWanted) =>
    askedWhen(call, row, { kind: SANDBOX_REQUEST_KIND.STOP, args: {} }, when, notYet(call));

  const stopped = (call: SandboxCall, target: SandboxTarget) =>
    Effect.gen(function* () {
      const row = yield* foundTarget(call, target);

      if (Option.isNone(row) || row.value.desiredState === HOST_SANDBOX_STATE.CREATING) return;
      const read = row.value;

      const sameRun = Effect.map(
        lockedHostSandboxRun(read.name),
        Option.exists(
          (now) =>
            now.desiredState === read.desiredState &&
            now.startedAt.getTime() === read.startedAt.getTime(),
        ),
      );

      const gone = yield* halted(call, read, sameRun).pipe(
        Effect.map(Option.as(false)),
        Effect.catchTag("SandboxGone", () => Effect.succeed(Option.some(true))),
      );

      if (Option.isNone(gone)) return;

      if (gone.value) {
        yield* stored(call)(markHostSandboxWanted(read.name, HOST_SANDBOX_STATE.DELETED));
      } else if (read.desiredState === HOST_SANDBOX_STATE.RUNNING) {
        yield* stored(call)(markHostSandboxStoppedInRun(read.name, read.startedAt));
      }
    });

  const settledCreate =
    (call: SandboxCall, row: RequestRow) => (failure: SandboxUnavailable | SandboxGone) =>
      failure instanceof SandboxUnavailable && failure.detail === SAID.NO_ANSWER
        ? Effect.void
        : Effect.ignore(stored(call)(markHostSandboxWanted(row.name, HOST_SANDBOX_STATE.DELETED)));

  const deleted = (call: SandboxCall, name: string) =>
    Effect.gen(function* () {
      const row = yield* found(call, name);

      if (Option.isNone(row)) return;
      yield* asked(call, row.value, { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} });
      yield* stored(call)(markHostSandboxWanted(name, HOST_SANDBOX_STATE.DELETED));
    });

  const stateRead = (call: SandboxCall, row: HostSandboxRow) =>
    asked(call, row, { kind: SANDBOX_REQUEST_KIND.GET, args: {} }).pipe(
      Effect.map((read) => ({
        state: hostState(row, hostVmAnswer(read.state, runningOf(row))),
        session: read.session,
      })),
      Effect.catchTag("SandboxUnavailable", (failure) => {
        const state = hostState(row, PROVIDER_ANSWER.UNREAD);

        return state.kind === SANDBOX_KNOWN.UNKNOWN
          ? Effect.fail(failure)
          : Effect.succeed({ state, session: undefined });
      }),
    );

  const listed = (name: string) =>
    Effect.gen(function* () {
      const row = yield* found(SANDBOX_CALL.GET, name);

      if (Option.isNone(row) || row.value.desiredState === HOST_SANDBOX_STATE.CREATING) {
        return undefined;
      }

      const { state, session } = yield* stateRead(SANDBOX_CALL.GET, row.value);

      if (isGone(state)) return undefined;

      if (
        state.kind !== SANDBOX_KNOWN.UP ||
        row.value.desiredState === HOST_SANDBOX_STATE.STOPPED
      ) {
        return listedOf(row.value, state);
      }

      const now = yield* refreshed(SANDBOX_CALL.GET, row.value, session);

      if (Option.isNone(now)) return undefined;

      return listedOf(now.value, stateAfterRefresh(row.value, now.value, state));
    });

  const created = (call: SandboxCall, ask: HostSandboxCreate) =>
    Effect.gen(function* () {
      if ("snapshotId" in ask.from) {
        return yield* Effect.fail(unsupported(call, SANDBOX_CAPABILITY.SNAPSHOT));
      }

      const seed = seedOf(ask.drive);

      if (ask.drive !== undefined && !("own" in ask.drive) && seed === undefined) {
        return yield* Effect.fail(unsupported(call, SANDBOX_CAPABILITY.DRIVE_FORK));
      }

      const agentId = ask.tags[AGENT_TAG];

      if (agentId === undefined || !AGENT_ID.test(agentId)) {
        return yield* Effect.fail(unavailable(call, SAID.NO_AGENT));
      }

      const agent = yield* stored(call)(hostAgentOf(agentId));

      if (Option.isNone(agent)) return yield* Effect.fail(unavailable(call, SAID.NO_AGENT));

      const { userId, deviceId, organizationId } = agent.value;

      const ready =
        organizationId === null
          ? Option.none()
          : yield* stored(call)(hostWorkspaceSeed({ userId, deviceId, organizationId }));

      return yield* madeFor(
        call,
        ask,
        { ...agent.value, kind: HOST_SANDBOX_KIND.AGENT },
        seed,
        Option.getOrUndefined(ready)?.imageDigest ?? undefined,
      );
    });

  const madeFor = (
    call: SandboxCall,
    ask: SandboxCreate & {
      readonly user?: { readonly name: string; readonly homeFolders: readonly string[] };
    },
    owner: HostOwner,
    seed: SandboxSeed | undefined,
    readyImage: string | undefined,
  ) =>
    Effect.gen(function* () {
      const pinned = yield* pinnedImage;

      if (Option.isNone(pinned)) return yield* Effect.fail(unavailable(call, SAID.NO_IMAGE));

      const { userId, deviceId, organizationId, kind } = owner;
      yield* ring(call);
      const machine = yield* standing(call, userId, deviceId);

      const seeded = machine.seeds ? seed : undefined;
      const image = machine.seeds ? (readyImage ?? pinned.value) : pinned.value;
      const vcpus = ask.vcpus ?? HOST_SANDBOX.DEFAULT_VCPUS;
      const now = new Date(yield* Clock.currentTimeMillis);
      const user = ask.user ?? DEFAULT_USER;

      const row: HostSandboxRow = {
        name: ask.label,
        userId,
        deviceId,
        organizationId,
        kind,
        tags: { ...ask.tags },
        imageDigest: image,
        arch: machine.arch,
        desiredState: HOST_SANDBOX_STATE.CREATING,
        lastUsedAt: now,
        startedAt: now,
        session: null,
      };

      if (!(yield* stored(call)(recordHostSandbox(row)))) {
        return yield* Effect.fail(new SandboxNameTaken({ call }));
      }

      const made = yield* asked(
        call,
        row,
        {
          kind: SANDBOX_REQUEST_KIND.CREATE,
          args: {
            image,
            vcpus,
            memoryMib: vcpus * HOST_SANDBOX.MIB_PER_VCPU,
            user: user.name,
            homeFolders: [...user.homeFolders],
            tags: { ...ask.tags },
            branchable: false,
            env: { ...ask.env },
            ...(seeded === undefined ? undefined : { seed: seeded }),
          },
        },
        HOST_SANDBOX.CREATE_WAIT,
      ).pipe(Effect.tapError(settledCreate(call, row)));

      const madeAt = new Date(yield* Clock.currentTimeMillis);
      yield* stored(call)(recordHostSandboxArch(row.name, made.arch));
      const running = yield* stored(call)(markHostSandboxRunning(row.name, madeAt));

      const madeRow = {
        ...row,
        arch: made.arch,
        desiredState: HOST_SANDBOX_STATE.RUNNING,
        lastUsedAt: madeAt,
      };

      if (made.session !== undefined) return yield* startedAs(call, madeRow, madeAt, made.session);

      if (running) yield* stored(call)(idleCheckArmed(row.name, madeAt));

      return madeRow;
    });

  const stillCreating = (row: HostSandboxRow) =>
    Effect.map(
      Clock.currentTimeMillis,
      (now) =>
        row.desiredState === HOST_SANDBOX_STATE.CREATING &&
        now - row.startedAt.getTime() < Duration.toMillis(HOST_SANDBOX.CREATE_WAIT),
    );

  const wokenOrGone = (call: SandboxCall, row: HostSandboxRow) =>
    started(call, row).pipe(
      Effect.map((woken) => Option.some(openedOf(woken))),
      Effect.catchTag("SandboxGone", () => Effect.succeed(Option.none<OpenedSandbox>())),
    );

  const deletedFirst = (call: SandboxCall, row: HostSandboxRow) =>
    asked(call, row, { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} }).pipe(
      Effect.catchTag("SandboxGone", () => Effect.void),
      Effect.as(Option.none<OpenedSandbox>()),
    );

  const standingOpened = (call: SandboxCall, row: HostSandboxRow) =>
    Effect.gen(function* () {
      if (row.desiredState === HOST_SANDBOX_STATE.STOPPED) return yield* wokenOrGone(call, row);

      if (yield* stillCreating(row)) {
        return yield* Effect.fail(unavailable(call, SAID.CREATING, true));
      }

      const { state, session } = yield* stateRead(call, row);

      if (isGone(state)) return Option.none<OpenedSandbox>();

      if (row.desiredState === HOST_SANDBOX_STATE.CREATING) return yield* deletedFirst(call, row);

      if (state.kind !== SANDBOX_KNOWN.UP) return yield* wokenOrGone(call, row);

      const now = yield* refreshed(call, row, session);

      if (Option.isNone(now)) return yield* deletedFirst(call, row);

      if (stateAfterRefresh(row, now.value, state).kind === SANDBOX_KNOWN.UP) {
        return Option.some(openedOf(now.value));
      }

      return yield* wokenOrGone(call, now.value);
    });

  const openedOrCreated = (ask: SandboxGetOrCreate) =>
    Effect.gen(function* () {
      const call = SANDBOX_CALL.GET_OR_CREATE;
      const standingRow = ask.id === undefined ? Option.none() : yield* found(call, ask.id);

      if (Option.isSome(standingRow)) {
        const standing = yield* standingOpened(call, standingRow.value);

        if (Option.isSome(standing)) {
          return { sandbox: standing.value, created: false } satisfies SandboxGotOrCreated;
        }

        yield* stored(call)(
          markHostSandboxWanted(standingRow.value.name, HOST_SANDBOX_STATE.DELETED),
        );
      }

      const row = yield* created(call, ask).pipe(
        Effect.catchTag("SandboxNameTaken", () =>
          Effect.fail(unavailable(call, SAID.CREATING, true)),
        ),
      );

      return { sandbox: openedOf(row), created: true } satisfies SandboxGotOrCreated;
    });

  const resumed = (name: string) =>
    Effect.gen(function* () {
      const standingRow = yield* found(SANDBOX_CALL.RESUME, name);

      if (Option.isNone(standingRow)) return undefined;

      return Option.getOrUndefined(yield* standingOpened(SANDBOX_CALL.RESUME, standingRow.value));
    });

  const ran = (
    target: SandboxTarget,
    ask: {
      readonly command: string;
      readonly args: readonly string[];
      readonly cwd?: string;
      readonly env?: Readonly<Record<string, string>>;
    },
    call: SandboxCall = SANDBOX_CALL.RUN,
    user: string = DEFAULT_USER.name,
  ) =>
    Effect.gen(function* () {
      const row = yield* targetRow(call, target);
      const limit = HOST_SANDBOX.RUN_LIMIT;

      const read = yield* asked(
        call,
        row,
        {
          kind: SANDBOX_REQUEST_KIND.RUN,
          args: {
            command: [...shellLine(ask.command, ask.args)],
            user,
            env: envAs(user, ask.env),
            ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
            timeoutMs: Duration.toMillis(limit),
          },
        },
        Duration.sum(limit, HOST_SANDBOX.ANSWER_WAIT),
      );

      return { exitCode: read.exitCode, stdout: read.stdout, stderr: read.stderr };
    });

  const written = (
    target: SandboxTarget,
    files: readonly SandboxFile[],
    call: SandboxCall = SANDBOX_CALL.FS_WRITE,
    owner: string = HOST_SANDBOX.ROOT,
  ) =>
    Effect.gen(function* () {
      const row = yield* targetRow(call, target);
      const sent: SentFile[] = [];

      for (const file of files) {
        if (file.contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILES_DECODED_BYTES) {
          return yield* Effect.fail(unavailable(call, SAID.TOO_BIG));
        }

        const contents = sentContents(file.contents);

        if (contents.contents.byteLength > SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES) {
          return yield* Effect.fail(unavailable(call, SAID.TOO_BIG));
        }

        sent.push({
          file: { path: file.path, ...contents, mode: file.mode, owner },
          decodedBytes: file.contents.byteLength,
        });
      }

      for (const batch of writeBatchesOf(sent)) {
        yield* asked(call, row, {
          kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
          args: { files: batch },
        });
      }
    });

  const exited = (target: SandboxTarget, commandId: string, within: Duration.Duration) =>
    Effect.gen(function* () {
      const row = yield* foundTarget(SANDBOX_CALL.CMD, target);

      if (Option.isNone(row)) return COMMAND_GONE;

      const read = yield* asked(
        SANDBOX_CALL.CMD,
        row.value,
        {
          kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
          args: { commandId, waitMs: Duration.toMillis(within) },
        },
        Duration.sum(within, HOST_SANDBOX.ANSWER_WAIT),
      );

      return read.exitCode satisfies CommandExit;
    });

  const touched = (name: string, bound: TouchBound) =>
    Effect.gen(function* () {
      const call = SANDBOX_CALL.TOUCH;
      const row = yield* found(call, name);

      if (Option.isNone(row) || row.value.desiredState !== HOST_SANDBOX_STATE.RUNNING) return false;

      const now = yield* Clock.currentTimeMillis;
      const endsAt = idleDueAt(row.value.lastUsedAt);

      if (bound.endingWithin !== undefined && endsAt - now > bound.endingWithin) return false;

      const usedAt = new Date(Math.max(now, (bound.until ?? now) - IDLE_MS));
      const used = yield* stored(call)(markHostSandboxUsed(name, usedAt));

      if (used && endsAt <= now) yield* stored(call)(idleCheckArmed(name, usedAt));

      return used;
    });

  const service: HostSandboxService = {
    provider: SANDBOX_PROVIDER.HOST,
    namespace: "",
    ids: SANDBOX_IDS.LABELED,
    defaultVcpus: HOST_SANDBOX.DEFAULT_VCPUS,
    untouchedLifetime: undefined,
    snapshotRetention: undefined,
    portAuth: SANDBOX_PORT_AUTH.NONE,
    gitCredential: SANDBOX_GIT_CREDENTIAL.HEADER_FILE,
    capabilities: {
      extendTimeout: false,
      snapshot: false,
      snapshotKeepsSource: false,
      snapshotEventual: false,
      sizes: false,
      pause: true,
      pauseKeepsMemory: false,
      stdin: false,
      volumes: false,
    },
    putAway: Effect.succeed(PUT_AWAY.PAUSE),
    get: (name) => listed(name),
    ownDriveStands: (name) => Effect.map(found(SANDBOX_CALL.GET, name), Option.isSome),
    create: (ask) => Effect.map(created(SANDBOX_CALL.CREATE, ask), openedOf),
    getOrCreate: (ask) => openedOrCreated(ask),
    resume: (name) => resumed(name),
    delete: (name) => deleted(SANDBOX_CALL.DELETE, name),
    deleteDrive: (name) => deleted(SANDBOX_CALL.DELETE, name),
    volumeStands: () => Effect.fail(unsupported(SANDBOX_CALL.VOLUME, SANDBOX_CAPABILITY.VOLUMES)),
    deleteVolume: () => Effect.fail(unsupported(SANDBOX_CALL.VOLUME, SANDBOX_CAPABILITY.VOLUMES)),
    volumeNames: Effect.fail(unsupported(SANDBOX_CALL.VOLUME, SANDBOX_CAPABILITY.VOLUMES)),
    pause: (target) => stopped(SANDBOX_CALL.PAUSE, target),
    route: () => Effect.fail(unsupported(SANDBOX_CALL.ROUTE, SANDBOX_CAPABILITY.PORTS)),
    run: (target, ask) => ran(target, ask),
    start: (target, ask) =>
      Effect.gen(function* () {
        if (ask.stdin === true) {
          return yield* Effect.fail(unsupported(SANDBOX_CALL.CMD, SANDBOX_CAPABILITY.STDIN));
        }

        const row = yield* targetRow(SANDBOX_CALL.CMD, target);
        const commandId = randomUUID();
        const user = "user" in ask ? ask.user : ask.sudo ? HOST_SANDBOX.ROOT : DEFAULT_USER.name;

        yield* asked(SANDBOX_CALL.CMD, row, {
          kind: SANDBOX_REQUEST_KIND.START_COMMAND,
          args: {
            commandId,
            command: [...shellLine(ask.command, ask.args)],
            user,
            env: envAs(user, ask.env),
            ...(ask.cwd === undefined ? undefined : { cwd: ask.cwd }),
          },
        });

        return commandId;
      }),
    commandInput: () => Effect.fail(unsupported(SANDBOX_CALL.CMD, SANDBOX_CAPABILITY.STDIN)),
    commandExit: (target, commandId, within = HOST_SANDBOX.EXIT_WAIT) =>
      exited(target, commandId, within),
    commandStderrTail: (target, commandId, secrets = []) =>
      Effect.gen(function* () {
        const row = yield* targetRow(SANDBOX_CALL.LOGS, target);

        const read = yield* asked(SANDBOX_CALL.LOGS, row, {
          kind: SANDBOX_REQUEST_KIND.STDERR_TAIL,
          args: { commandId, maxBytes: HOST_SANDBOX.STDERR_BYTES },
        });

        return read.stderr === ""
          ? undefined
          : redactedTail(read.stderr, secrets, HOST_SANDBOX.STDERR_TAIL_CHARS);
      }),
    kill: (target, commandId) =>
      Effect.gen(function* () {
        const row = yield* foundTarget(SANDBOX_CALL.KILL, target);

        if (Option.isNone(row)) return;
        yield* asked(SANDBOX_CALL.KILL, row.value, {
          kind: SANDBOX_REQUEST_KIND.KILL,
          args: { commandId },
        });
      }),
    writeFiles: (target, files) => written(target, files),
    stageFiles: (target, files) => Effect.as(written(target, files), ":"),
    readFile: (target, path, maxBytes) =>
      Effect.map(
        ran(target, {
          command: "bash",
          args: ["-c", READ_SCRIPT, "read-file", path, String(maxBytes)],
        }),
        (read) =>
          read.exitCode === 0 ? new Uint8Array(Buffer.from(read.stdout, "base64")) : undefined,
      ),
    updateNetworkPolicy: (_target, policy) =>
      Object.keys(policy.hosts).length === 0
        ? Effect.void
        : Effect.fail(unsupported(SANDBOX_CALL.NETWORK_POLICY, SANDBOX_CAPABILITY.EGRESS_SWAP)),
    snapshot: () => Effect.fail(unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT)),
    snapshotSource: () =>
      Effect.fail(unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT)),
    snapshotStarted: () =>
      Effect.fail(unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT)),
    snapshotProgress: () =>
      Effect.fail(unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT)),
    deleteSnapshot: () =>
      Effect.fail(unsupported(SANDBOX_CALL.SNAPSHOT, SANDBOX_CAPABILITY.SNAPSHOT)),
    touch: (name, bound = {}) => touched(name, bound),
    pinnedImage,
    seedBuilderOpened: ({ name, base, ...owner }) =>
      Effect.map(
        madeFor(
          SANDBOX_CALL.CREATE,
          {
            label: name,
            from: { blank: true },
            tags: { [ORGANIZATION_TAG]: owner.organizationId },
            env: {},
            user: { name: AGENT_USER, homeFolders: [] },
          },
          { ...owner, kind: HOST_SANDBOX_KIND.WORKSPACE_SOURCE },
          { base, mountPath: REPOSITORY_SANDBOX_CONTRACT.PATH.SEED },
          undefined,
        ),
        openedOf,
      ),
    seedPublished: (name, base) =>
      Effect.gen(function* () {
        const call = SANDBOX_CALL.SNAPSHOT;
        const row = yield* rowOf(call, name);

        const published = yield* asked(
          call,
          row,
          { kind: SANDBOX_REQUEST_KIND.PUBLISH_SEED, args: { base } },
          HOST_SANDBOX.PUBLISH_WAIT,
        );

        return published.sizeBytes;
      }),
    seedDeleted: (row, base) =>
      Effect.asVoid(
        asked(SANDBOX_CALL.DELETE, row, { kind: SANDBOX_REQUEST_KIND.DELETE_SEED, args: { base } }),
      ),
  };

  return service;
}

const claimedIdle = (row: HostSandboxRow, before: Date) => {
  const claimed = claimIdleHostSandbox(row.name, before);
  const agentId = row.tags["agentId"];

  return agentId === undefined
    ? claimed
    : Effect.map(
        holdingRunnerIfFree(agentId, claimed),
        Option.getOrElse(() => false),
      );
};

const reopenIdleClaim = (row: HostSandboxRow) =>
  Effect.ignore(
    reopenHostSandboxIdleClaim(row.name, row.startedAt).pipe(Effect.tapError(logStoreFailure)),
  );

const pauseClaimedIdle = (sandbox: SandboxService, row: HostSandboxRow) =>
  sandbox
    .pause({ name: row.name, running: runningOf(row) })
    .pipe(Effect.onError(() => reopenIdleClaim(row)));

const stoppedIfStillIdle = (sandbox: SandboxService, row: HostSandboxRow, before: Date) =>
  Effect.gen(function* () {
    if (!(yield* claimedIdle(row, before))) return false;
    yield* pauseClaimedIdle(sandbox, row);

    return true;
  });

export function hostSandboxEntry(service: SandboxService): SandboxServiceEntry {
  return {
    key: SANDBOX_PROVIDER.HOST,
    service,
    declared: { ports: [], portAuth: SANDBOX_PORT_AUTH.NONE, billed: false },
    arch: () => DEVICE_ARCH.ARM64,
    cloudPlaceable: false,
    snapshotExpiry: undefined,
  };
}

export const hostVmSandbox: Effect.Effect<SandboxService, SandboxUnavailable, SandboxRegistry> =
  Effect.flatMap(SandboxRegistry, (registry) => {
    const entry = registry.entry(SANDBOX_PROVIDER.HOST);

    return entry !== undefined && "service" in entry
      ? Effect.succeed(entry.service)
      : Effect.fail(
          new SandboxUnavailable({ retryable: false, detail: "this deployment runs no host VMs" }),
        );
  });

const machineOnline = (row: HostSandboxRow, now: number) =>
  Effect.map(
    hostMachineOf(row.userId, row.deviceId),
    Option.exists(
      (machine) =>
        now - machine.lastSeenAt.getTime() <= MAC_PRESENCE.FRESH_MS &&
        !machine.refusesVms &&
        machine.runsVms,
    ),
  );

export const stopIdleHostSandboxes = (
  now: number,
): Effect.Effect<number, SandboxUnavailable | StoreFailure, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const sandbox = yield* hostVmSandbox;
    const before = new Date(now - IDLE_MS);
    const idle = yield* idleHostSandboxes(before, IDLE_SWEEP.BATCH);
    const claimed: HostSandboxRow[] = [];

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        yield* restore(
          Effect.forEach(
            idle,
            (row) =>
              Effect.gen(function* () {
                if (!(yield* machineOnline(row, now))) return;

                if (yield* claimedIdle(row, before)) claimed.push(row);
              }),
            { concurrency: IDLE_SWEEP.CONCURRENCY, discard: true },
          ),
        ).pipe(
          Effect.onError(() =>
            Effect.forEach(claimed, reopenIdleClaim, {
              concurrency: IDLE_SWEEP.CONCURRENCY,
              discard: true,
            }),
          ),
        );

        if (claimed.length === 0) return 0;

        yield* afterResponse(
          "the sweep's idle host VM stops",
          restore(
            Effect.forEach(
              claimed,
              (row) =>
                pauseClaimedIdle(sandbox, row).pipe(
                  Effect.catch((failure) =>
                    Effect.logWarning(`an idle host VM was not stopped: ${failure._tag}`),
                  ),
                ),
              { concurrency: IDLE_SWEEP.CONCURRENCY, discard: true },
            ),
          ),
        );

        return claimed.length;
      }),
    );
  });

const idleRowOf = (name: string, now: number) =>
  Effect.map(hostSandboxNamed(name), (row) => {
    if (Option.isNone(row) || row.value.desiredState !== HOST_SANDBOX_STATE.RUNNING) {
      return Result.fail(DUE_CHECK_SETTLED);
    }

    const dueAt = idleDueAt(row.value.lastUsedAt);

    return dueAt > now ? Result.fail(dueCheckMoved(dueAt)) : Result.succeed(row.value);
  });

function heldPastIdle(now: number): DueCheckAnswer {
  return dueCheckMoved(now + IDLE_MS);
}

export const HOST_VM_IDLE_CHECK: DueCheckHandler = {
  handle: (name) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const read = yield* idleRowOf(name, now);

      if (Result.isFailure(read)) return read.failure;

      if (yield* stoppedIfStillIdle(yield* hostVmSandbox, read.success, new Date(now - IDLE_MS))) {
        return DUE_CHECK_ACTED;
      }

      const after = yield* idleRowOf(name, now);

      return Result.isFailure(after) ? after.failure : heldPastIdle(now);
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(idleHostSandboxes(new Date(now - IDLE_MS - graceMs), limit), (rows) =>
      rows.map((row) => ({ id: row.name, dueAt: idleDueAt(row.lastUsedAt) })),
    ),
};

export const hostSandboxLayer = (
  image: Effect.Effect<string, unknown>,
): Layer.Layer<HostSandbox, never, DatabaseServices> =>
  Layer.effect(
    HostSandbox,
    Effect.gen(function* () {
      const context = yield* Effect.context<DatabaseServices>();
      const environment = yield* Effect.serviceOption(HostedEnvironment);

      return hostSandboxOf({
        context,
        keys: Option.getOrUndefined(environment)?.providerKeyEncryptionKeys,
        image,
      });
    }),
  );
