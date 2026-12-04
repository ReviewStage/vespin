import { Effect, Predicate } from "effect";
import { BeforeSandboxDelete, type SandboxService } from "./sandbox.js";
import type { ListedSandbox, OpenedSandbox, SandboxTarget } from "./vocabulary.js";

function namespaceOf(namespace: string) {
  const inner = (name: string) => `${namespace}${name}`;
  const holds = (name: string) => name.startsWith(namespace);
  const outer = (name: string) => (holds(name) ? name.slice(namespace.length) : name);

  const target = (each: SandboxTarget): SandboxTarget =>
    Predicate.isString(each) ? inner(each) : { ...each, name: inner(each.name) };

  const listed = <S extends ListedSandbox>(each: S): S => ({ ...each, name: outer(each.name) });

  return { inner, outer, target, listed };
}

export function namespacedSandbox(sandbox: SandboxService, namespace: string): SandboxService {
  const named = namespaceOf(namespace);

  const handedOuter = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const hook = yield* BeforeSandboxDelete;

      return yield* Effect.provideService(effect, BeforeSandboxDelete, (name) =>
        hook(named.outer(name)),
      );
    });

  return {
    provider: sandbox.provider,
    untouchedLifetime: sandbox.untouchedLifetime,
    get: (name) =>
      Effect.map(sandbox.get(named.inner(name)), (found) =>
        found === undefined ? undefined : named.listed(found),
      ),
    resume: (name) => Effect.map(sandbox.resume(named.inner(name)), named.listed),
    create: (ask) =>
      Effect.map(sandbox.create({ ...ask, name: named.inner(ask.name) }), named.listed),
    getOrCreate: (ask, onCreate) =>
      handedOuter(
        Effect.map(
          sandbox.getOrCreate(
            { ...ask, name: named.inner(ask.name) },
            onCreate === undefined
              ? undefined
              : (created: OpenedSandbox) => onCreate(named.listed(created)),
          ),
          named.listed,
        ),
      ),
    delete: (name) => handedOuter(sandbox.delete(named.inner(name))),
    route: (target, port) => sandbox.route(named.target(target), port),
    run: (target, ask) => sandbox.run(named.target(target), ask),
    start: (target, ask) => sandbox.start(named.target(target), ask),
    commandExit: (target, commandId, within) =>
      sandbox.commandExit(named.target(target), commandId, within),
    commandStderrTail: (target, commandId, secrets) =>
      sandbox.commandStderrTail(named.target(target), commandId, secrets),
    kill: (target, commandId) => sandbox.kill(named.target(target), commandId),
    writeFiles: (target, files) => sandbox.writeFiles(named.target(target), files),
    snapshot: (target) => sandbox.snapshot(named.target(target)),
    deleteSnapshot: (snapshotId) => sandbox.deleteSnapshot(snapshotId),
    touch: (name, bound) => sandbox.touch(named.inner(name), bound),
  };
}
