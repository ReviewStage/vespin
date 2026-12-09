import { SANDBOX_RECORD_KIND, type SandboxRecordKind } from "@repo/wire";
import { Effect, Predicate } from "effect";
import type { SandboxService } from "./sandbox.js";
import {
  SANDBOX_CALL,
  SANDBOX_IDS,
  type SandboxCall,
  type SandboxError,
  type SandboxSource,
  type SandboxTarget,
  SandboxUnavailable,
} from "./vocabulary.js";

export interface SandboxRecord {
  readonly provider: string;
  readonly namespace: string;
  readonly kind: SandboxRecordKind;
  readonly id: string;
}

export interface SandboxRecords {
  readonly holds: (record: SandboxRecord) => Effect.Effect<boolean, SandboxUnavailable>;
  readonly record: (record: SandboxRecord) => Effect.Effect<void, SandboxUnavailable>;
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

  const kept = (kind: SandboxRecordKind, id: string) =>
    records === undefined ? Effect.void : records.record(recordOf(kind, id));

  const forgotten = (kind: SandboxRecordKind, id: string) =>
    records === undefined ? Effect.void : records.forget(recordOf(kind, id));

  const keptBox = (id: string) => (opaque ? kept(SANDBOX_RECORD_KIND.SANDBOX, id) : Effect.void);

  const forgottenBox = (id: string) =>
    opaque ? forgotten(SANDBOX_RECORD_KIND.SANDBOX, id) : Effect.void;

  const refused = (call: SandboxCall, kind: SandboxRecordKind, id: string) => {
    const refusal = new SandboxUnavailable({
      call,
      retryable: false,
      detail: `${id} ${NOT_OURS[kind]}`,
    });

    return Effect.andThen(Effect.logError(refusal.message), Effect.fail(refusal));
  };

  const ours = <A>(
    call: SandboxCall,
    kind: SandboxRecordKind,
    id: string,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> =>
    Effect.flatMap(heldAs(kind, id), (holds) => (holds ? act() : refused(call, kind, id)));

  const within = <A>(
    call: SandboxCall,
    target: SandboxTarget,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> => ours(call, SANDBOX_RECORD_KIND.SANDBOX, idOf(target), act);

  const restoring = <A>(
    call: SandboxCall,
    from: SandboxSource,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> => {
    const snapshotId = snapshotOf(from);

    return snapshotId === undefined
      ? act()
      : ours(call, SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId, act);
  };

  return {
    ...sandbox,
    namespace: scope.namespace,
    get: (name) => within(SANDBOX_CALL.GET, name, () => sandbox.get(name)),
    create: (ask) =>
      restoring(SANDBOX_CALL.CREATE, ask.from, () =>
        Effect.tap(sandbox.create({ ...ask, label: labeled(ask.label) }), (opened) =>
          keptBox(opened.name),
        ),
      ),
    getOrCreate: (ask) => {
      const opened = () =>
        Effect.tap(sandbox.getOrCreate({ ...ask, label: labeled(ask.label) }), (got) =>
          got.created ? keptBox(got.sandbox.name) : Effect.void,
        );

      const restored = () => restoring(SANDBOX_CALL.GET_OR_CREATE, ask.from, opened);

      return ask.id === undefined
        ? restored()
        : within(SANDBOX_CALL.GET_OR_CREATE, ask.id, restored);
    },
    resume: (name) => within(SANDBOX_CALL.RESUME, name, () => sandbox.resume(name)),
    delete: (name) =>
      within(SANDBOX_CALL.DELETE, name, () =>
        Effect.andThen(sandbox.delete(name), forgottenBox(name)),
      ),
    pause: (target) => within(SANDBOX_CALL.PAUSE, target, () => sandbox.pause(target)),
    route: (target, port) => within(SANDBOX_CALL.ROUTE, target, () => sandbox.route(target, port)),
    run: (target, ask) => within(SANDBOX_CALL.CMD, target, () => sandbox.run(target, ask)),
    start: (target, ask) => within(SANDBOX_CALL.CMD, target, () => sandbox.start(target, ask)),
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
    snapshot: (target) =>
      within(SANDBOX_CALL.SNAPSHOT, target, () =>
        Effect.tap(sandbox.snapshot(target), (snapshotId) =>
          kept(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId),
        ),
      ),
    deleteSnapshot: (snapshotId) =>
      ours(SANDBOX_CALL.SNAPSHOT, SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId, () =>
        Effect.andThen(
          sandbox.deleteSnapshot(snapshotId),
          forgotten(SANDBOX_RECORD_KIND.SNAPSHOT, snapshotId),
        ),
      ),
  };
}
