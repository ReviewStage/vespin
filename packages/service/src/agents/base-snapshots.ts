import { createHash } from "node:crypto";
import { BASE_SNAPSHOT_STATE } from "@repo/database/base-snapshot-vocabulary";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import {
  type BaseSnapshotBuild,
  type BaseSnapshotKey,
  baseSnapshotBuildFailed,
  baseSnapshotBuildOf,
  baseSnapshotBuilt,
  baseSnapshotExpired,
  claimBaseSnapshotBuild,
  type ReadyBaseSnapshot,
  readyBaseSnapshotFor,
} from "@repo/database/models/base-snapshots";
import { causeKind, failureKind } from "@repo/runtime/effect";
import {
  ImageNotReady,
  isSandboxError,
  Sandbox,
  SandboxRegistry,
  type SandboxRunning,
  SandboxUnavailable,
  scrubbedOutput,
  touchedWhileOpen,
} from "@repo/sandbox";
import { cutText } from "@repo/wire";
import { send } from "@vercel/queue";
import {
  Cause,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Data,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Predicate,
  Ref,
  Result,
  Schedule,
  Schema,
} from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import {
  QUEUE_ACKNOWLEDGED,
  QUEUE_UNDECODABLE,
  type QueueAnswer,
  queueConsumer,
} from "../queues/queue-consumer.js";
import { BASE_SNAPSHOT_BUILD } from "./base-snapshot-build-bounds.js";
import {
  AGENT_RUNNER_FOLDER,
  AgentImage,
  type AgentImageFiles,
  type AgentImageMissing,
  type AgentImageService,
  type AgentSnapshotSource,
  agentImageFilesAt,
  type ImageFile,
  PROVISION_FILE,
  type Provision,
} from "./coder-host/agent-image.js";
import { sudoLogCleared } from "./sandbox-credentials.js";
import { leftBehindRecorded } from "./sandbox-left-behind.js";

type BaseSnapshotBuildServices = DatabaseServices | Sandbox | SandboxRegistry | AgentImage;

const BUILD_SANDBOX = { PREFIX: "base-snapshot-", DIGEST: 32 } as const;

const BUILD_TAG = { PURPOSE: "purpose", BASE_SNAPSHOT: "base-snapshot" } as const;

const PROVISION_DIRECTORY = "/tmp/agent-provision";

const PROVISION_FILE_MODE = 0o644;

const OUTPUT_TAIL = 4000;

const STDERR_LINES = 20;

const FAILED_LINE_CHARS = 500;

const OUTPUT_LINE_BREAK = /\r\n|\r|\n/u;

const PROGRESS_LINE = /■|\d+% of /u;

const STEP_LINE = /^== step: (.+)$/u;

const FAILED_COMMAND_LINE = /^provision\.sh: line \d+: /u;

const NO_STEP = "before any step";

const PACKAGE_FAILURE_LINE = /^(?:E: .*|dpkg: error processing package .*)$/gmu;

const BASE_GONE_TRIES = 8;

const IMAGE_MISSING = "the agents' image could not be read";

const BASE_UNREAD = "the base snapshot could not be read";

const BUILD_REFUSED = "the sandbox image could not be built";

const PUBLISH_OUTCOME = { REJECTED: "rejected", UNCONFIRMED: "unconfirmed" } as const;

type PublishOutcome = (typeof PUBLISH_OUTCOME)[keyof typeof PUBLISH_OUTCOME];

const buildMessageSchema = Schema.Struct({
  provisionHash: Schema.String,
  vcpus: Schema.Number,
  provider: Schema.String,
});

type BaseSnapshotMessage = typeof buildMessageSchema.Type;

const decodeBuildMessage = Schema.decodeUnknownEffect(buildMessageSchema);

class BaseSnapshotNotPublished extends Data.TaggedError("BaseSnapshotNotPublished")<{
  readonly outcome: PublishOutcome;
  readonly reason: string;
}> {}

interface BaseSnapshotPublication {
  readonly message: BaseSnapshotMessage;
  readonly idempotencyKey: string;
}

type QueueSend = (
  topic: string,
  message: BaseSnapshotMessage,
  options: { readonly idempotencyKey: string; readonly retentionSeconds: number },
) => Promise<{ readonly messageId: string | null }>;

class BaseSnapshotUnprovisioned extends Data.TaggedError("BaseSnapshotUnprovisioned")<{
  readonly exitCode: number;
  readonly step: string | undefined;
  readonly stderrLines: readonly string[];
  readonly stdoutTail: string;
}> {}

interface BaseSnapshotBuildsService {
  readonly publish: (
    publication: BaseSnapshotPublication,
  ) => Effect.Effect<string | undefined, BaseSnapshotNotPublished, BaseSnapshotBuildServices>;
}

function buildSandboxName(key: BaseSnapshotKey, claimedAt: Date): string {
  const digest = createHash("sha256")
    .update(key.provider)
    .update("\0")
    .update(key.provisionHash)
    .update("\0")
    .update(String(key.vcpus))
    .update("\0")
    .update(String(claimedAt.getTime()))
    .digest("hex");

  return `${BUILD_SANDBOX.PREFIX}${digest.slice(0, BUILD_SANDBOX.DIGEST)}`;
}

function publicationOf(
  key: BaseSnapshotKey,
  generation: Option.Option<Date>,
): BaseSnapshotPublication {
  const idempotencyKey = createHash("sha256")
    .update(key.provider)
    .update("\0")
    .update(key.namespace)
    .update("\0")
    .update(key.provisionHash)
    .update("\0")
    .update(String(key.vcpus))
    .update("\0")
    .update(Option.match(generation, { onNone: () => "", onSome: (at) => String(at.getTime()) }))
    .digest("hex");

  return {
    message: { provisionHash: key.provisionHash, vcpus: key.vcpus, provider: key.provider },
    idempotencyKey,
  };
}

const keyFor = (provision: Provision, vcpus: number | undefined) =>
  Effect.map(
    Sandbox,
    (sandbox): BaseSnapshotKey => ({
      provider: sandbox.provider,
      namespace: sandbox.namespace,
      provisionHash: provision.hash,
      vcpus: sandbox.capabilities.sizes ? (vcpus ?? sandbox.defaultVcpus) : sandbox.defaultVcpus,
    }),
  );

const staleBefore = (now: Date) =>
  new Date(now.getTime() - Duration.toMillis(BASE_SNAPSHOT_BUILD.STALE_AFTER));

export const builderDeleted = (name: string): Effect.Effect<void, never, Sandbox> =>
  Effect.flatMap(Sandbox, (api) => api.delete(name)).pipe(
    Effect.asVoid,
    Effect.catchCause((cause) =>
      Effect.logWarning(`the builder sandbox ${name} was not deleted: ${causeKind(cause)}`),
    ),
  );

function outputLines(output: string): readonly string[] {
  return scrubbedOutput(output)
    .split(OUTPUT_LINE_BREAK)
    .map((line) => line.trimEnd())
    .filter((line) => line !== "" && !PROGRESS_LINE.test(line));
}

function unprovisioned(ran: {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}): BaseSnapshotUnprovisioned {
  const stdout = outputLines(ran.stdout);

  return new BaseSnapshotUnprovisioned({
    exitCode: ran.exitCode,
    step: stdout.findLast((line) => STEP_LINE.test(line))?.match(STEP_LINE)?.[1],
    stderrLines: outputLines(ran.stderr).slice(-STDERR_LINES),
    stdoutTail: stdout.join("\n").slice(-OUTPUT_TAIL),
  });
}

const unprovisionedLogged = (failure: BaseSnapshotUnprovisioned) =>
  Effect.gen(function* () {
    const step = failure.step ?? NO_STEP;

    yield* Effect.logWarning(
      `a base snapshot's provisioning exited ${failure.exitCode} in ${step}; stderr: ${failure.stderrLines.join(" | ")}`,
    );
    yield* Effect.logWarning(`a base snapshot's provisioning output: ${failure.stdoutTail}`);
    yield* packageFailureLogged(`${failure.stdoutTail}\n${failure.stderrLines.join("\n")}`);
  });

const packageFailureLogged = (outputTail: string) => {
  const lines = outputTail.match(PACKAGE_FAILURE_LINE) ?? [];

  return lines.length === 0
    ? Effect.void
    : Effect.logWarning(`a base snapshot's package install failed: ${lines.join(" | ")}`);
};

const unprovisionedSaid = (failure: BaseSnapshotUnprovisioned) => {
  const said = `provisioning exited ${failure.exitCode} in ${failure.step ?? NO_STEP}`;

  const line =
    failure.stderrLines.find((each) => FAILED_COMMAND_LINE.test(each)) ??
    failure.stderrLines.at(-1);

  return line === undefined ? said : `${said}: ${cutText(line, FAILED_LINE_CHARS)}`;
};

const buildFailure = (failure: { readonly _tag: string }) => {
  if (failure instanceof BaseSnapshotUnprovisioned) return unprovisionedSaid(failure);

  return isSandboxError(failure) ? failure.message : failureKind(failure);
};

const filesUnder = (folder: string, files: readonly ImageFile[]) =>
  files.map((file) => ({
    path: `${folder}/${file.name}`,
    contents: file.contents,
    mode: PROVISION_FILE_MODE,
  }));

const provisioned = (running: SandboxRunning, provision: Provision, runner: readonly ImageFile[]) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    yield* touchedWhileOpen(api.touch(running.name));
    yield* api.writeFiles(running, [
      ...filesUnder(PROVISION_DIRECTORY, provision.files),
      ...filesUnder(`${PROVISION_DIRECTORY}/${AGENT_RUNNER_FOLDER}`, runner),
    ]);

    const ran = yield* api.run(running, {
      command: "sudo",
      args: ["-n", "bash", `${PROVISION_DIRECTORY}/${PROVISION_FILE.SCRIPT}`],
      cwd: "/",
      within: BASE_SNAPSHOT_BUILD.PROVISION_DEADLINE,
    });

    if (ran.exitCode !== 0) return yield* unprovisioned(ran);

    yield* sudoLogCleared(api, running);

    return (yield* api.snapshot(running)).id;
  }).pipe(Effect.scoped);

const builtSnapshot = (
  key: BaseSnapshotKey,
  claimedAt: Date,
  files: AgentImageFiles,
  provision: Provision,
) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    const runner = yield* files.runner;

    const created = yield* leftBehindRecorded(api)(
      api.create({
        label: buildSandboxName(key, claimedAt),
        from: { blank: true },
        tags: { [BUILD_TAG.PURPOSE]: BUILD_TAG.BASE_SNAPSHOT },
        vcpus: key.vcpus,
        env: {},
      }),
    );

    return yield* provisioned(created, provision, runner).pipe(
      Effect.ensuring(builderDeleted(created.name)),
    );
  }).pipe(Effect.withSpan("web/buildBaseSnapshot"));

const consumeBaseSnapshotBuild = (
  message: BaseSnapshotMessage,
): Effect.Effect<QueueAnswer, AgentImageMissing | StoreFailure, BaseSnapshotBuildServices> =>
  Effect.gen(function* () {
    const image = yield* AgentImage;
    const provision = yield* image.provision;

    if (provision.hash !== message.provisionHash) {
      yield* Effect.logInfo("a base snapshot build named another deployment's provisioning");

      return QUEUE_ACKNOWLEDGED;
    }

    const key = yield* keyFor(provision, message.vcpus);
    const claimedAt = yield* DateTime.nowAsDate;

    if (!(yield* claimBaseSnapshotBuild(key, claimedAt, staleBefore(claimedAt)))) {
      return QUEUE_ACKNOWLEDGED;
    }

    const built = yield* Effect.result(builtSnapshot(key, claimedAt, image, provision));
    const settledAt = yield* DateTime.nowAsDate;

    if (Result.isFailure(built)) {
      yield* Predicate.isTagged(built.failure, "BaseSnapshotUnprovisioned")
        ? unprovisionedLogged(built.failure)
        : Effect.logWarning(`a base snapshot build failed: ${failureKind(built.failure)}`);

      yield* baseSnapshotBuildFailed(key, claimedAt, settledAt, buildFailure(built.failure));

      return QUEUE_ACKNOWLEDGED;
    }

    const recorded = yield* baseSnapshotBuilt(key, claimedAt, settledAt, built.success);

    yield* recorded
      ? Effect.logInfo("a base snapshot was built")
      : Effect.logWarning(
          "a base snapshot was built after its claim went stale; it is left to expire",
        );

    return QUEUE_ACKNOWLEDGED;
  }).pipe(
    Effect.withSpan("web/consumeBaseSnapshotBuild"),
    Effect.annotateLogs({ provisionHash: message.provisionHash, vcpus: message.vcpus }),
  );

const consumeOnProvider = (message: BaseSnapshotMessage) =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;
    const asked = message.provider;
    const provider = registry.cloudProviders.find((each) => each === asked);

    if (provider === undefined) {
      yield* Effect.logWarning(
        `a base snapshot build named a provider this deployment does not run: ${asked}`,
      );

      return QUEUE_ACKNOWLEDGED;
    }

    return yield* Effect.provideService(
      consumeBaseSnapshotBuild(message),
      Sandbox,
      yield* registry.cloud(provider),
    );
  });

const queuedPublish =
  (sending: QueueSend) =>
  ({ message, idempotencyKey }: BaseSnapshotPublication) =>
    Effect.tryPromise({
      try: () =>
        sending(BASE_SNAPSHOT_BUILD.TOPIC, message, {
          idempotencyKey,
          retentionSeconds: Math.ceil(Duration.toSeconds(BASE_SNAPSHOT_BUILD.RETENTION)),
        }),
      catch: (failure) =>
        new BaseSnapshotNotPublished({
          outcome: PUBLISH_OUTCOME.REJECTED,
          reason: failureKind(failure),
        }),
    }).pipe(
      Effect.timeoutOption(BASE_SNAPSHOT_BUILD.PUBLISH_WAIT),
      Effect.flatMap((sent) =>
        Option.isSome(sent)
          ? Effect.succeed(sent.value.messageId ?? undefined)
          : Effect.fail(
              new BaseSnapshotNotPublished({
                outcome: PUBLISH_OUTCOME.UNCONFIRMED,
                reason: "outlasted its bound",
              }),
            ),
      ),
    );

const deliveredInProcess = (message: BaseSnapshotMessage) =>
  consumeBaseSnapshotBuild(message).pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.logWarning(`a base snapshot build failed in process: ${causeKind(cause)}`),
    ),
    runAsSystem(BASE_SNAPSHOT_BUILD.TOPIC),
  );

const inProcessPublish = ({
  message,
}: BaseSnapshotPublication): Effect.Effect<string | undefined, never, BaseSnapshotBuildServices> =>
  Effect.gen(function* () {
    const services = yield* Effect.context<BaseSnapshotBuildServices>();
    yield* Effect.forkDetach(deliveredInProcess(message).pipe(Effect.provideContext(services)));

    return undefined;
  });

const BaseSnapshotBuilds = Context.Reference<BaseSnapshotBuildsService>(
  "@repo/service/BaseSnapshotBuilds",
  { defaultValue: () => ({ publish: inProcessPublish }) },
);

export const baseSnapshotBuildsQueuedWith = (sending: QueueSend) =>
  Layer.succeed(BaseSnapshotBuilds, { publish: queuedPublish(sending) });

export const baseSnapshotBuildsFromEnvironment = Layer.unwrap(
  Effect.map(Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)), (deployment) =>
    Option.exists(
      deployment,
      (named) =>
        named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
    )
      ? baseSnapshotBuildsQueuedWith(send)
      : Layer.succeed(BaseSnapshotBuilds, { publish: inProcessPublish }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

const buildOf = (key: BaseSnapshotKey) =>
  baseSnapshotBuildOf(key).pipe(
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: BASE_UNREAD })),
  );

const claimable = (build: Option.Option<BaseSnapshotBuild>, now: Date) =>
  Option.match(build, {
    onNone: () => true,
    onSome: ({ state, updatedAt }) =>
      state === BASE_SNAPSHOT_STATE.EXPIRED ||
      ((state === BASE_SNAPSHOT_STATE.BUILDING || state === BASE_SNAPSHOT_STATE.FAILED) &&
        updatedAt <= staleBefore(now)),
  });

const notReady = (build: Option.Option<BaseSnapshotBuild>, now: Date) =>
  Effect.gen(function* () {
    if (Option.isNone(build)) return yield* new ImageNotReady({});
    const { state, failure, buildStartedAt, updatedAt } = build.value;

    if (state === BASE_SNAPSHOT_STATE.FAILED && updatedAt > staleBefore(now)) {
      return yield* new SandboxUnavailable({
        retryable: false,
        detail: failure === null ? BUILD_REFUSED : `${BUILD_REFUSED}: ${failure}`,
      });
    }

    if (state !== BASE_SNAPSHOT_STATE.BUILDING) return yield* new ImageNotReady({});

    return yield* new ImageNotReady({
      buildingForMinutes: Math.floor(
        Duration.toMinutes(Duration.millis(now.getTime() - buildStartedAt.getTime())),
      ),
    });
  });

const generationOf = (build: Option.Option<BaseSnapshotBuild>) =>
  Option.map(build, ({ updatedAt }) => updatedAt);

const notPublishedLogged = (failure: BaseSnapshotNotPublished, unconfirmed: boolean) =>
  unconfirmed
    ? Effect.logError(
        `a base snapshot build's publish was unconfirmed after its retries: ${failure.reason}; it may still land under its idempotency key, and the next open publishes it again`,
      )
    : Effect.logError(
        `a base snapshot build was rejected by its queue after its retries: ${failure.reason}; the next open publishes it again`,
      );

const buildPublished = (publication: BaseSnapshotPublication) =>
  Effect.gen(function* () {
    const builds = yield* BaseSnapshotBuilds;
    const unconfirmed = yield* Ref.make(false);

    const sent = yield* builds.publish(publication).pipe(
      Effect.tapError((failure) =>
        failure.outcome === PUBLISH_OUTCOME.UNCONFIRMED ? Ref.set(unconfirmed, true) : Effect.void,
      ),
      Effect.retry({
        schedule: Schedule.spaced(BASE_SNAPSHOT_BUILD.PUBLISH_RETRY.SPACED),
        times: BASE_SNAPSHOT_BUILD.PUBLISH_RETRY.TIMES,
      }),
      Effect.result,
    );

    if (Result.isFailure(sent))
      return yield* notPublishedLogged(sent.failure, yield* Ref.get(unconfirmed));

    yield* Effect.logInfo(
      sent.success === undefined
        ? "a base snapshot build was handed to this process"
        : `a base snapshot build was published as message ${sent.success}`,
    );
  }).pipe(
    Effect.annotateLogs({
      provisionHash: publication.message.provisionHash,
      vcpus: publication.message.vcpus,
    }),
  );

const publishedOnceIfClaimable = (
  key: BaseSnapshotKey,
  build: Option.Option<BaseSnapshotBuild>,
  now: Date,
  published: Ref.Ref<boolean>,
) =>
  Effect.gen(function* () {
    if (!claimable(build, now) || (yield* Ref.getAndSet(published, true))) return;

    yield* buildPublished(publicationOf(key, generationOf(build)));
  });

const fallenBack = (
  key: BaseSnapshotKey,
  fallback: ReadyBaseSnapshot,
  now: Date,
  published: Ref.Ref<boolean>,
) =>
  buildOf(key).pipe(
    Effect.matchEffect({
      onFailure: () =>
        Effect.logWarning(
          "a base snapshot's own build row could not be read; the open uses an older base and publishes no build",
        ),
      onSuccess: (build) => publishedOnceIfClaimable(key, build, now, published),
    }),
    Effect.as({ snapshotId: fallback.snapshotId } satisfies AgentSnapshotSource),
  );

const chosenBase = (
  provision: Provision,
  vcpus: number | undefined,
  published: Ref.Ref<boolean> | undefined,
) =>
  Effect.gen(function* () {
    const key = yield* keyFor(provision, vcpus);
    const once = published ?? (yield* Ref.make(false));

    const chosen = yield* readyBaseSnapshotFor(key).pipe(
      Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: BASE_UNREAD })),
    );

    const now = yield* DateTime.nowAsDate;

    if (Option.isSome(chosen)) {
      const { provisionHash, vcpus: chosenVcpus, snapshotId } = chosen.value;

      return provisionHash === key.provisionHash && chosenVcpus === key.vcpus
        ? ({ snapshotId } satisfies AgentSnapshotSource)
        : yield* fallenBack(key, chosen.value, now, once);
    }

    const build = yield* buildOf(key);
    yield* publishedOnceIfClaimable(key, build, now, once);

    return yield* notReady(build, now);
  });

const expiredKeyRebuilt = (key: BaseSnapshotKey) =>
  buildOf(key).pipe(
    Effect.matchEffect({
      onFailure: () =>
        Effect.logWarning(
          "an expired base snapshot's build row could not be read; the next open publishes its build",
        ),
      onSuccess: (build) => buildPublished(publicationOf(key, generationOf(build))),
    }),
  );

const expiredRebuilt = (provision: Provision, snapshotId: string) =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const now = new Date(yield* Clock.currentTimeMillis);

    const expired = yield* baseSnapshotExpired(
      { provider: sandbox.provider, namespace: sandbox.namespace },
      snapshotId,
      now,
    );

    yield* Effect.forEach(
      expired,
      (key) => expiredKeyRebuilt({ ...key, provisionHash: provision.hash }),
      { discard: true },
    );

    if (expired.length > 0) yield* Effect.logWarning("a base snapshot expired; it is built again");
  });

export function agentImageFromDirectory(
  directory: string,
): Layer.Layer<AgentImage, never, DatabaseServices | SandboxRegistry> {
  return Layer.effect(
    AgentImage,
    Effect.gen(function* () {
      const context = yield* Effect.context<DatabaseServices | SandboxRegistry>();
      const builds = yield* BaseSnapshotBuilds;
      const files = agentImageFilesAt(directory);

      const image: AgentImageService = {
        ...files,
        base: (vcpus, published) =>
          Effect.flatMap(
            Effect.mapError(
              files.provision,
              () => new SandboxUnavailable({ detail: IMAGE_MISSING }),
            ),
            (provision) => chosenBase(provision, vcpus, published),
          ).pipe(within),
        baseGone: (snapshotId) =>
          Effect.flatMap(files.provision, (provision) =>
            expiredRebuilt(provision, snapshotId),
          ).pipe(
            Effect.catch((failure) =>
              Effect.logWarning(`an expired base snapshot was not marked: ${failureKind(failure)}`),
            ),
            within,
          ),
        fromBase: (vcpus, published) => (create) =>
          Effect.flatMap(image.base(vcpus, published), (base) =>
            create(base).pipe(
              Effect.tapError((failure) =>
                Predicate.isTagged(failure, "SnapshotGone")
                  ? image.baseGone(base.snapshotId)
                  : Effect.void,
              ),
            ),
          ).pipe(
            Effect.retry({
              times: BASE_GONE_TRIES,
              while: (failure) => Predicate.isTagged(failure, "SnapshotGone"),
            }),
          ),
      };

      function within<A, E>(effect: Effect.Effect<A, E, BaseSnapshotBuildServices>) {
        return effect.pipe(
          Effect.provideService(BaseSnapshotBuilds, builds),
          Effect.provideService(AgentImage, image),
          Effect.provideContext(context),
        );
      }

      return image;
    }),
  );
}

export function baseSnapshotBuildsHandler(
  services: Context.Context<DatabaseServices | SandboxRegistry>,
  image: Layer.Layer<AgentImage, never, DatabaseServices | SandboxRegistry>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    BASE_SNAPSHOT_BUILD.TOPIC,
    (message) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(decodeBuildMessage(message));

        if (Option.isNone(decoded)) {
          yield* Effect.logError("a base-snapshot-builds message did not decode; it is dropped");

          return QUEUE_UNDECODABLE;
        }

        return yield* consumeOnProvider(decoded.value).pipe(Effect.provide(image));
      }),
    BASE_SNAPSHOT_BUILD.FAILED_AGAIN,
  );
}
