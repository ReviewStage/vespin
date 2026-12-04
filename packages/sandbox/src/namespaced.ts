import { Effect, Predicate } from "effect";
import { EndedSessionsOnDelete, type SandboxService } from "./sandbox.js";
import type {
  ListedSandbox,
  OpenedSandbox,
  SandboxCreate,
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

  const ask = (each: SandboxCreate): SandboxCreate => ({
    ...each,
    name: inner(each.name),
    tags: tags(each.tags),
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

  const handedOuter = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const hand = yield* EndedSessionsOnDelete;

      return yield* Effect.provideService(effect, EndedSessionsOnDelete, (sessions) =>
        hand(sessions.map(named.session)),
      );
    });

  return {
    provider: sandbox.provider,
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
    resume: (name) => Effect.map(sandbox.resume(named.inner(name)), named.listed),
    create: (ask) => handedOuter(Effect.map(sandbox.create(named.ask(ask)), named.listed)),
    getOrCreate: (ask, onCreate) =>
      handedOuter(
        Effect.map(
          sandbox.getOrCreate(
            named.ask(ask),
            onCreate === undefined
              ? undefined
              : (created: OpenedSandbox) => onCreate(named.listed(created)),
          ),
          named.listed,
        ),
      ),
    delete: (name, keeping) => handedOuter(sandbox.delete(named.inner(name), keeping)),
    stop: (target) => sandbox.stop(named.target(target)),
    updateTags: (name, tags) => sandbox.updateTags(named.inner(name), named.tags(tags)),
    updatePorts: (name, ports) => sandbox.updatePorts(named.inner(name), ports),
    run: (target, ask) => sandbox.run(named.target(target), ask),
    start: (target, ask) => sandbox.start(named.target(target), ask),
    commandExit: (target, commandId, within) =>
      sandbox.commandExit(named.target(target), commandId, within),
    commandStderrTail: (target, commandId, secrets) =>
      sandbox.commandStderrTail(named.target(target), commandId, secrets),
    kill: (target, commandId) => sandbox.kill(named.target(target), commandId),
    writeFiles: (target, files) => sandbox.writeFiles(named.target(target), files),
    openInteractive: (target) => sandbox.openInteractive(named.target(target)),
    connectPty: (shell) => sandbox.connectPty(shell),
    snapshot: (target, expiresAfter) => sandbox.snapshot(named.target(target), expiresAfter),
    deleteSnapshot: (snapshotId) => sandbox.deleteSnapshot(snapshotId),
    touch: (name, bound) => sandbox.touch(named.inner(name), bound),
  };
}
