import {
  SANDBOX_IMAGE_REPOSITORY,
  SANDBOX_REQUEST_BOUNDS,
} from "@repo/features/sandbox-request-wire";
import { Clock, Duration, Effect, Option, Stream, SubscriptionRef } from "effect";
import * as FileSystem from "effect/FileSystem";
import { smolvmCreate, smolvmDelete } from "../node/smolvm/smolvm-client.js";
import { HOST_VM_DISK, HOST_VM_EGRESS_RULES, HOST_VM_GUEST_SUBNET } from "./host-vms.js";
import {
  type DiskFreeBytes,
  SMOLVM_DISK,
  type SmolvmRecentImages,
  smolvmRecentImages,
} from "./smolvm-disk.js";

export const AGENT_IMAGE_WARMING = {
  NAME: "vespin-image-warm",
  EVERY: Duration.minutes(5),
  WITHIN: Duration.millis(SANDBOX_REQUEST_BOUNDS.CREATE_DEADLINE_MS),
  VCPUS: 1,
  MEMORY_MB: 1024,
} as const;

const MS_PER_SECOND = 1000;

interface AgentImagesDependencies {
  readonly socket: string;
  readonly machines: string;
  readonly wanted: SubscriptionRef.SubscriptionRef<string | undefined>;
  readonly asking: Effect.Effect<unknown>;
  readonly diskFreeBytes: DiskFreeBytes;
}

export interface AgentImages {
  readonly booted: (digest: string) => Effect.Effect<string>;
  readonly keptWarm: Effect.Effect<never>;
}

const referenceOf = (digest: string) => `${SANDBOX_IMAGE_REPOSITORY}@${digest}`;

export const UNCACHED_AGENT_IMAGES: AgentImages = {
  booted: (digest) => Effect.succeed(referenceOf(digest)),
  keptWarm: Effect.never,
};

const bootedOf = (wanted: string, recent: SmolvmRecentImages) => {
  const cached = recent
    .map(([image]) => image)
    .filter((image) => image.startsWith(referenceOf("")));

  return cached.includes(wanted) ? wanted : (cached[0] ?? wanted);
};

export const agentImages = Effect.fnUntraced(function* (dependencies: AgentImagesDependencies) {
  const { socket, machines, wanted, asking, diskFreeBytes } = dependencies;
  const fileSystem = yield* FileSystem.FileSystem;

  const recentImages = smolvmRecentImages(machines).pipe(
    Effect.provideService(FileSystem.FileSystem, fileSystem),
  );

  const booted = Effect.fnUntraced(function* (digest: string) {
    yield* SubscriptionRef.update(wanted, (named) => named ?? digest);
    const image = referenceOf(digest);
    const booting = bootedOf(image, yield* recentImages);

    if (booting !== image) {
      yield* Effect.logInfo("a VM boots the last cached agent image while the new one downloads");
    }

    return booting;
  });

  const cachedSince = (image: string, startedAt: number) =>
    Effect.map(recentImages, (recent) =>
      recent.some(
        ([cached, usedAt]) => cached === image && usedAt >= Math.floor(startedAt / MS_PER_SECOND),
      ),
    );

  const pulled = Effect.fnUntraced(function* (image: string) {
    const free = yield* diskFreeBytes(machines);

    if (free !== undefined && free < SMOLVM_DISK.SEED_MIN_FREE_BYTES) return false;
    const startedAt = yield* Clock.currentTimeMillis;
    const deleted = smolvmDelete(socket, AGENT_IMAGE_WARMING.NAME);
    yield* deleted;

    yield* smolvmCreate(socket, {
      name: AGENT_IMAGE_WARMING.NAME,
      image,
      cpus: AGENT_IMAGE_WARMING.VCPUS,
      memoryMb: AGENT_IMAGE_WARMING.MEMORY_MB,
      network: true,
      env: {},
      egressRules: HOST_VM_EGRESS_RULES,
      storageGb: HOST_VM_DISK.STORAGE_GB,
      overlayGb: HOST_VM_DISK.OVERLAY_GB,
      diskVolumes: HOST_VM_DISK.VOLUMES,
      guestSubnet: HOST_VM_GUEST_SUBNET,
    }).pipe(Effect.ensuring(Effect.ignore(deleted)));

    return yield* cachedSince(image, startedAt);
  });

  const warmed = (digest: string) =>
    pulled(referenceOf(digest)).pipe(
      Effect.timeoutOption(AGENT_IMAGE_WARMING.WITHIN),
      Effect.map(Option.getOrElse(() => false)),
      Effect.orElseSucceed(() => false),
      Effect.flatMap((cached) =>
        cached
          ? Effect.void
          : Effect.logWarning("the agent image was not cached; it is pulled again in 5 minutes"),
      ),
    );

  const nextWanted = (isNext: (digest: string) => boolean) =>
    SubscriptionRef.changes(wanted).pipe(
      Stream.filter((digest) => digest !== undefined),
      Stream.filter(isNext),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
    );

  const keptWarm = Effect.forever(
    Effect.gen(function* () {
      yield* asking;
      const digest = yield* nextWanted(() => true);
      yield* warmed(digest);
      yield* Effect.raceFirst(
        Effect.sleep(AGENT_IMAGE_WARMING.EVERY),
        nextWanted((next) => next !== digest),
      );
    }),
  );

  return { booted, keptWarm } satisfies AgentImages;
});
