import { Effect, Predicate } from "effect";
import { EndedSessionsOnDelete, type SandboxService } from "./sandbox.js";
import type {
  CreatedSandbox,
  DriveOrigin,
  ListedSandbox,
  SandboxCreate,
  SandboxDrive,
  SandboxSession,
  SandboxTarget,
} from "./vocabulary.js";

function namespaceOf(namespace: string) {
  const inner = (name: string) => `${namespace}${name}`;
  const outer = (name: string) => name.slice(namespace.length);
  const holds = (name: string) => name.startsWith(namespace);

  const tags = (each: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(each).map(([key, value]) => [key, inner(value)]));

  const untagged = (each: Readonly<Record<string, string>> | undefined) =>
    each === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(each).map(([key, value]) => [key, holds(value) ? outer(value) : value]),
        );

  const target = (each: SandboxTarget): SandboxTarget =>
    Predicate.isString(each) ? inner(each) : { ...each, name: inner(each.name) };

  const origin = (each: DriveOrigin): DriveOrigin =>
    "base" in each ? { base: inner(each.base) } : { ownedBy: inner(each.ownedBy) };

  const drive = (each: SandboxDrive): SandboxDrive => {
    if ("fill" in each) return { ...each, fill: inner(each.fill) };

    return "fork" in each ? { ...each, fork: origin(each.fork) } : each;
  };

  const ask = (each: SandboxCreate): SandboxCreate => ({
    ...each,
    name: inner(each.name),
    tags: tags(each.tags),
    ...(each.drive === undefined ? undefined : { drive: drive(each.drive) }),
  });

  const listed = <S extends ListedSandbox>(each: S): S => ({
    ...each,
    name: outer(each.name),
    tags: untagged(each.tags),
  });

  const session = (each: SandboxSession): SandboxSession => ({
    ...each,
    sandboxName:
      each.sandboxName !== undefined && holds(each.sandboxName)
        ? outer(each.sandboxName)
        : each.sandboxName,
  });

  return { inner, holds, tags, target, ask, listed, session };
}

export function namespacedSandbox(sandbox: SandboxService, namespace: string): SandboxService {
  const named = namespaceOf(namespace);

  // Note that a delete hands its ended sessions on beneath this layer, so
  // they are named here as every other read names them, without the
  // namespace, which is how their owner was recorded.
  const handedOuter = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const hand = yield* EndedSessionsOnDelete;

      return yield* Effect.provideService(effect, EndedSessionsOnDelete, (sessions) =>
        hand(sessions.map(named.session)),
      );
    });

  return {
    listTagged: (tag, value) =>
      Effect.map(sandbox.listTagged(tag, named.inner(value)), (listed) =>
        listed.filter((each) => named.holds(each.name)).map(named.listed),
      ),
    sessionsOf: (name) =>
      Effect.map(sandbox.sessionsOf(named.inner(name)), (sessions) => sessions.map(named.session)),
    get: (name) =>
      Effect.map(sandbox.get(named.inner(name)), (found) =>
        found === undefined ? undefined : named.listed(found),
      ),
    driveStands: (name) => sandbox.driveStands(named.inner(name)),
    ownDriveStands: (sandboxName) => sandbox.ownDriveStands(named.inner(sandboxName)),
    resume: (name) => Effect.map(sandbox.resume(named.inner(name)), named.listed),
    create: (ask) => handedOuter(Effect.map(sandbox.create(named.ask(ask)), named.listed)),
    getOrCreate: (ask, onCreate) =>
      handedOuter(
        Effect.map(
          sandbox.getOrCreate(
            named.ask(ask),
            onCreate === undefined
              ? undefined
              : (created: CreatedSandbox) => onCreate(named.listed(created)),
          ),
          named.listed,
        ),
      ),
    delete: (name) => handedOuter(sandbox.delete(named.inner(name))),
    deleteDrive: (name) => sandbox.deleteDrive(named.inner(name)),
    stop: (target) => sandbox.stop(named.target(target)),
    updateTags: (name, tags) => sandbox.updateTags(named.inner(name), named.tags(tags)),
    updatePorts: (name, ports) => sandbox.updatePorts(named.inner(name), ports),
    run: (target, ask) => sandbox.run(named.target(target), ask),
    start: (target, ask) => sandbox.start(named.target(target), ask),
    writeStdin: (target, commandId, text) =>
      sandbox.writeStdin(named.target(target), commandId, text),
    commandExit: (target, commandId, within) =>
      sandbox.commandExit(named.target(target), commandId, within),
    commandStderrTail: (target, commandId, secrets) =>
      sandbox.commandStderrTail(named.target(target), commandId, secrets),
    kill: (target, commandId) => sandbox.kill(named.target(target), commandId),
    writeFiles: (target, files) => sandbox.writeFiles(named.target(target), files),
    openInteractive: (target) => sandbox.openInteractive(named.target(target)),
    connectPty: (shell) => sandbox.connectPty(shell),
    updateNetworkPolicy: (target, policy) =>
      sandbox.updateNetworkPolicy(named.target(target), policy),
    snapshot: (target, expiresAfter) => sandbox.snapshot(named.target(target), expiresAfter),
    touch: (name, bound) => sandbox.touch(named.inner(name), bound),
  };
}
