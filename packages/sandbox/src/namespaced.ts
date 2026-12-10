import { Effect, Predicate } from "effect";
import type { SandboxService } from "./sandbox.js";
import {
  SANDBOX_CALL,
  SANDBOX_IDS,
  type SandboxActivity,
  type SandboxCall,
  type SandboxError,
  type SandboxTarget,
  SandboxUnavailable,
} from "./vocabulary.js";

export interface SandboxScope {
  readonly namespace: string;
  readonly holds: (id: string) => boolean;
}

function idOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

export function namespacedSandbox(sandbox: SandboxService, scope: SandboxScope): SandboxService {
  const labeled = (label: string) => `${scope.namespace}${label}`;
  const held = (id: string) => sandbox.ids === SANDBOX_IDS.OPAQUE || scope.holds(id);

  const within = <A>(
    call: SandboxCall,
    target: SandboxTarget,
    act: () => Effect.Effect<A, SandboxError>,
  ): Effect.Effect<A, SandboxError> => {
    const id = idOf(target);

    if (held(id)) return act();

    const refused = new SandboxUnavailable({
      call,
      retryable: false,
      detail: `${id} is not this deployment's sandbox`,
    });

    return Effect.andThen(Effect.logError(refused.message), Effect.fail(refused));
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

  return {
    ...sandbox,
    namespace: scope.namespace,
    get: (name) => within(SANDBOX_CALL.GET, name, () => sandbox.get(name)),
    create: (ask) => sandbox.create({ ...ask, label: labeled(ask.label) }),
    getOrCreate: (ask) => {
      const opened = () => sandbox.getOrCreate({ ...ask, label: labeled(ask.label) });

      return ask.id === undefined ? opened() : within(SANDBOX_CALL.GET_OR_CREATE, ask.id, opened);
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
    snapshot: (target) => within(SANDBOX_CALL.SNAPSHOT, target, () => sandbox.snapshot(target)),
    activity: activityWithin(sandbox.activity),
    snapshotSource: (target) =>
      within(SANDBOX_CALL.SNAPSHOT, target, () => sandbox.snapshotSource(target)),
    snapshotStarted: (target, source) =>
      within(SANDBOX_CALL.SNAPSHOT, target, () => sandbox.snapshotStarted(target, source)),
    snapshotProgress: (name, taking) =>
      within(SANDBOX_CALL.SNAPSHOT, name, () => sandbox.snapshotProgress(name, taking)),
  };
}
