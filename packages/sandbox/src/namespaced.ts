import { Effect, Predicate } from "effect";
import type { SandboxService } from "./sandbox.js";
import {
  SANDBOX_CALL,
  SANDBOX_IDS,
  type SandboxCall,
  type SandboxCreate,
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
    create: (ask) => ownMounts(ask, () => sandbox.create({ ...ask, label: labeled(ask.label) })),
    getOrCreate: (ask) => {
      const opened = () =>
        ownMounts(ask, () => sandbox.getOrCreate({ ...ask, label: labeled(ask.label) }));

      return ask.id === undefined ? opened() : within(SANDBOX_CALL.GET_OR_CREATE, ask.id, opened);
    },
    resume: (name) => within(SANDBOX_CALL.RESUME, name, () => sandbox.resume(name)),
    delete: (name) => within(SANDBOX_CALL.DELETE, name, () => sandbox.delete(name)),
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
    snapshot: (target) => within(SANDBOX_CALL.SNAPSHOT, target, () => sandbox.snapshot(target)),
    volumeStands: (name) => ownVolume(name, () => sandbox.volumeStands(name)),
    deleteVolume: (name) => ownVolume(name, () => sandbox.deleteVolume(name)),
    volumeNames: Effect.map(sandbox.volumeNames, (names) => names.filter(scope.holds)),
  };
}
