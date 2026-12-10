import { SANDBOX_RECORD_KIND, type SandboxRecordKind } from "@repo/wire";
import { type Duration, Effect, Predicate } from "effect";
import type { SandboxService } from "./sandbox.js";
import {
  SANDBOX_CALL,
  SANDBOX_IDS,
  type SandboxActivity,
  type SandboxCall,
  type SandboxCreate,
  type SandboxError,
  type SandboxSource,
  type SandboxTarget,
  SandboxUnavailable,
  SNAPSHOT_PROGRESS,
  SnapshotGone,
} from "./vocabulary.js";

export interface SandboxRecord {
  readonly provider: string;
  readonly namespace: string;
  readonly kind: SandboxRecordKind;
  readonly id: string;
}

export interface SandboxRecords {
  readonly holds: (record: SandboxRecord) => Effect.Effect<boolean, SandboxUnavailable>;
  readonly record: (
    record: SandboxRecord,
    retention: Duration.Duration | undefined,
  ) => Effect.Effect<void, SandboxUnavailable>;
  readonly forget: (record: SandboxRecord) => Effect.Effect<void, SandboxUnavailable>;
}

export interface SandboxScope {
  readonly namespace: string;
  readonly holds: (id: string) => boolean;
  readonly records?: SandboxRecords | undefined;
}

const NOT_OURS = {
  [SANDBOX_RECORD_KIND.SANDBOX]: "is not this deployment's sandbox",
  [SANDBOX_RECORD_KIND.SNAPSHOT]: "is not this deployment's snapshot",
} as const satisfies Record<SandboxRecordKind, string>;

function idOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

function snapshotOf(from: SandboxSource): string | undefined {
  return "snapshotId" in from ? from.snapshotId : undefined;
}

export function namespacedSandbox(sandbox: SandboxService, scope: SandboxScope): SandboxService {
  const labeled = (label: string) => `${scope.namespace}${label}`;
  const { records } = scope;
  const opaque = sandbox.ids === SANDBOX_IDS.OPAQUE;

  const recordOf = (kind: SandboxRecordKind, id: string): SandboxRecord => ({
    provider: sandbox.provider,
    namespace: scope.namespace,
    kind,
    id,
  });

  const recorded = (kind: SandboxRecordKind, id: string) =>
    records === undefined ? Effect.succeed(true) : records.holds(recordOf(kind, id));

  const heldAs = (kind: SandboxRecordKind, id: string) =>
    kind === SANDBOX_RECORD_KIND.SANDBOX && !opaque
      ? Effect.succeed(scope.holds(id))
      : recorded(kind, id);

  const keptOrUndone = <A>(
    made: Effect.Effect<A, SandboxError>,
    kind: SandboxRecordKind,
    idOfMade: (made: A) => string | undefined,
    undo: (id: string) => Effect.Effect<void, SandboxError>,
  ): Effect.Effect<A, SandboxError> =>
    Effect.tap(made, (value) => {
      const id = idOfMade(value);

      if (records === undefined || id === undefined) return Effect.void;

      return records
        .record(
          recordOf(kind, id),
          kind === SANDBOX_RECORD_KIND.SNAPSHOT ? sandbox.snapshotRetention : undefined,
        )
        .pipe(Effect.tapError(() => Effect.ignore(undo(id))));
    });

  const boxOf = (name: string) => (opaque ? name : undefined);

  const snapshotForgotten = (snapshotId: string) =>
    records === undefined
      ? Effect.void
      : records
          .forget(recordOf(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId))
          .pipe(Effect.catch((unforgotten) => Effect.logWarning(unforgotten.message)));

  const notOurs = (call: SandboxCall, kind: SandboxRecordKind, id: string) =>
    new SandboxUnavailable({ call, retryable: false, detail: `${id} ${NOT_OURS[kind]}` });

  const ours = <A, E>(
    call: SandboxCall,
    kind: SandboxRecordKind,
    id: string,
    act: () => Effect.Effect<A, E>,
    otherwise: (refusal: SandboxUnavailable) => Effect.Effect<A, E>,
  ): Effect.Effect<A, E | SandboxUnavailable> =>
    Effect.flatMap(heldAs(kind, id), (holds) => {
      if (holds) return act();
      const refusal = notOurs(call, kind, id);

      return Effect.andThen(Effect.logError(refusal.message), otherwise(refusal));
    });

  const within = <A>(
    call: SandboxCall,
    target: SandboxTarget,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> =>
    ours(call, SANDBOX_RECORD_KIND.SANDBOX, idOf(target), act, Effect.fail);

  const restoring = <A>(
    call: SandboxCall,
    from: SandboxSource,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> => {
    const snapshotId = snapshotOf(from);

    if (snapshotId === undefined) return act();

    const forgetIfGone = (failure: SandboxError) =>
      failure instanceof SnapshotGone ? snapshotForgotten(snapshotId) : Effect.void;

    return ours(
      call,
      SANDBOX_RECORD_KIND.SNAPSHOT,
      snapshotId,
      () => Effect.tapError(act(), forgetIfGone),
      () => Effect.fail(new SnapshotGone({ call })),
    );
  };

  const activityWithin = (activity: SandboxActivity | undefined): SandboxActivity | undefined =>
    activity === undefined
      ? undefined
      : {
          hold: (name, leaseId, ttl) =>
            within(SANDBOX_CALL.ACTIVITY, name, () => activity.hold(name, leaseId, ttl)),
          release: (name, leaseId) =>
            within(SANDBOX_CALL.ACTIVITY, name, () => activity.release(name, leaseId)),
        };

  const ownVolume = <A>(name: string, act: () => Effect.Effect<A, SandboxError>) => {
    if (scope.holds(name)) return act();

    const refused = new SandboxUnavailable({
      call: SANDBOX_CALL.VOLUME,
      retryable: false,
      detail: `${name} is not this deployment's volume`,
    });

    return Effect.andThen(Effect.logError(refused.message), Effect.fail(refused));
  };

  const ownMounts = <A>(
    ask: SandboxCreate,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> => {
    const foreign = (ask.volumes ?? []).find((mount) => !scope.holds(mount.volume));

    return foreign === undefined ? act() : ownVolume(foreign.volume, act);
  };

  return {
    ...sandbox,
    namespace: scope.namespace,
    get: (name) => within(SANDBOX_CALL.GET, name, () => sandbox.get(name)),
    create: (ask) =>
      restoring(SANDBOX_CALL.CREATE, ask.from, () =>
        ownMounts(ask, () =>
          keptOrUndone(
            sandbox.create({ ...ask, label: labeled(ask.label) }),
            SANDBOX_RECORD_KIND.SANDBOX,
            (opened) => boxOf(opened.name),
            sandbox.delete,
          ),
        ),
      ),
    getOrCreate: (ask) => {
      const opened = () =>
        ownMounts(ask, () =>
          keptOrUndone(
            sandbox.getOrCreate({ ...ask, label: labeled(ask.label) }),
            SANDBOX_RECORD_KIND.SANDBOX,
            (got) => (got.created ? boxOf(got.sandbox.name) : undefined),
            sandbox.delete,
          ),
        );

      const restored = () => restoring(SANDBOX_CALL.GET_OR_CREATE, ask.from, opened);

      return ask.id === undefined
        ? restored()
        : within(SANDBOX_CALL.GET_OR_CREATE, ask.id, restored);
    },
    resume: (name) => within(SANDBOX_CALL.RESUME, name, () => sandbox.resume(name)),
    delete: (name) => within(SANDBOX_CALL.DELETE, name, () => sandbox.delete(name)),
    pause: (target) => within(SANDBOX_CALL.PAUSE, target, () => sandbox.pause(target)),
    route: (target, port) => within(SANDBOX_CALL.ROUTE, target, () => sandbox.route(target, port)),
    run: (target, ask) => within(SANDBOX_CALL.CMD, target, () => sandbox.run(target, ask)),
    start: (target, ask) => within(SANDBOX_CALL.CMD, target, () => sandbox.start(target, ask)),
    commandInput: (target, commandId, input) =>
      within(SANDBOX_CALL.CMD, target, () => sandbox.commandInput(target, commandId, input)),
    commandExit: (target, commandId, bound) =>
      within(SANDBOX_CALL.CMD, target, () => sandbox.commandExit(target, commandId, bound)),
    commandStderrTail: (target, commandId, secrets) =>
      within(SANDBOX_CALL.LOGS, target, () =>
        sandbox.commandStderrTail(target, commandId, secrets),
      ),
    kill: (target, commandId) =>
      within(SANDBOX_CALL.KILL, target, () => sandbox.kill(target, commandId)),
    writeFiles: (target, files) =>
      within(SANDBOX_CALL.FS_WRITE, target, () => sandbox.writeFiles(target, files)),
    readFile: (target, path, maxBytes) =>
      within(SANDBOX_CALL.FS_READ, target, () => sandbox.readFile(target, path, maxBytes)),
    snapshot: (target) =>
      within(SANDBOX_CALL.SNAPSHOT, target, () =>
        keptOrUndone(
          sandbox.snapshot(target),
          SANDBOX_RECORD_KIND.SNAPSHOT,
          (snapshot) => snapshot.id,
          sandbox.deleteSnapshot,
        ),
      ),
    deleteSnapshot: (snapshotId) =>
      ours(
        SANDBOX_CALL.SNAPSHOT,
        SANDBOX_RECORD_KIND.SNAPSHOT,
        snapshotId,
        () => Effect.andThen(sandbox.deleteSnapshot(snapshotId), snapshotForgotten(snapshotId)),
        () => Effect.void,
      ),
    activity: activityWithin(sandbox.activity),
    snapshotSource: (target) =>
      within(SANDBOX_CALL.SNAPSHOT, target, () => sandbox.snapshotSource(target)),
    snapshotStarted: (target, source) =>
      within(SANDBOX_CALL.SNAPSHOT, target, () =>
        keptOrUndone(
          sandbox.snapshotStarted(target, source),
          SANDBOX_RECORD_KIND.SNAPSHOT,
          (snapshot) => snapshot.id,
          sandbox.deleteSnapshot,
        ),
      ),
    snapshotProgress: (name, taking) =>
      within(SANDBOX_CALL.SNAPSHOT, name, () =>
        keptOrUndone(
          sandbox.snapshotProgress(name, taking),
          SANDBOX_RECORD_KIND.SNAPSHOT,
          (progress) =>
            progress.status === SNAPSHOT_PROGRESS.TAKEN ? progress.snapshotId : undefined,
          () => Effect.void,
        ),
      ),
    volumeStands: (name) => ownVolume(name, () => sandbox.volumeStands(name)),
    deleteVolume: (name) => ownVolume(name, () => sandbox.deleteVolume(name)),
    volumeNames: Effect.map(sandbox.volumeNames, (names) => names.filter(scope.holds)),
  };
}
