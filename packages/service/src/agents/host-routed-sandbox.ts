import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { hostSandboxesTagged, hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import {
  HostSandbox,
  type HostSandboxService,
  SANDBOX_CALL,
  Sandbox,
  type SandboxCall,
  type SandboxCreate,
  type SandboxError,
  type SandboxService,
  type SandboxTarget,
  SandboxUnavailable,
} from "@repo/sandbox";
import { type Context, Effect, Layer, Option, Predicate } from "effect";

function nameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

function storeUnavailable(failure: StoreFailure): Effect.Effect<never, SandboxUnavailable> {
  return Effect.andThen(
    Effect.logWarning("the host sandboxes could not be read", failure),
    Effect.fail(
      new SandboxUnavailable({ retryable: true, detail: "the host sandboxes could not be read" }),
    ),
  );
}

function hostLacks(call: SandboxCall): Effect.Effect<never, SandboxUnavailable> {
  return Effect.fail(new SandboxUnavailable({ call, detail: "a host sandbox has no such call" }));
}

function hostRoutedSandbox(
  cloud: SandboxService,
  host: HostSandboxService,
  database: Context.Context<DatabaseServices>,
): SandboxService {
  const onHost = (name: string) =>
    hostSandboxNamed(name).pipe(
      Effect.map(Option.isSome),
      Effect.catch(storeUnavailable),
      Effect.provideContext(database),
    );

  const providerOf = (name: string) =>
    Effect.map(onHost(name), (found): HostSandboxService => (found ? host : cloud));

  const providerOfAsk = (ask: SandboxCreate) =>
    ask.device === undefined ? providerOf(ask.name) : Effect.succeed(host);

  const via = <A>(
    name: string,
    use: (provider: HostSandboxService) => Effect.Effect<A, SandboxError>,
  ) => Effect.flatMap(providerOf(name), use);

  const cloudOnly = <A>(name: string, call: SandboxCall, inCloud: Effect.Effect<A, SandboxError>) =>
    Effect.flatMap(onHost(name), (found) => (found ? hostLacks(call) : inCloud));

  return {
    listTagged: (tag, value) =>
      Effect.gen(function* () {
        const hosted = yield* hostSandboxesTagged(tag, value).pipe(
          Effect.catch(storeUnavailable),
          Effect.provideContext(database),
        );

        const inCloud = yield* cloud.listTagged(tag, value);

        if (hosted.length === 0) return inCloud;

        return [...inCloud, ...(yield* host.listTagged(tag, value))];
      }),
    sessionsOf: (name) =>
      Effect.flatMap(onHost(name), (found) =>
        found ? Effect.succeed([]) : cloud.sessionsOf(name),
      ),
    get: (name) => via(name, (provider) => provider.get(name)),
    driveStands: (name) => via(name, (provider) => provider.driveStands(name)),
    ownDriveStands: (name) => via(name, (provider) => provider.ownDriveStands(name)),
    resume: (name) => via(name, (provider) => provider.resume(name)),
    create: (ask) => Effect.flatMap(providerOfAsk(ask), (provider) => provider.create(ask)),
    getOrCreate: (ask, onCreate) =>
      Effect.flatMap(providerOfAsk(ask), (provider) => provider.getOrCreate(ask, onCreate)),
    delete: (name) => via(name, (provider) => provider.delete(name)),
    deleteDrive: (name) => via(name, (provider) => provider.deleteDrive(name)),
    stop: (target) => via(nameOf(target), (provider) => provider.stop(target)),
    updateTags: (name, tags) => via(name, (provider) => provider.updateTags(name, tags)),
    updatePorts: (name, ports) =>
      cloudOnly(name, SANDBOX_CALL.PORTS, cloud.updatePorts(name, ports)),
    run: (target, ask) => via(nameOf(target), (provider) => provider.run(target, ask)),
    start: (target, ask) => via(nameOf(target), (provider) => provider.start(target, ask)),
    writeStdin: (target, commandId, text) =>
      via(nameOf(target), (provider) => provider.writeStdin(target, commandId, text)),
    commandExit: (target, commandId, within) =>
      via(nameOf(target), (provider) => provider.commandExit(target, commandId, within)),
    commandStderrTail: (target, commandId, secrets) =>
      via(nameOf(target), (provider) => provider.commandStderrTail(target, commandId, secrets)),
    kill: (target, commandId) =>
      via(nameOf(target), (provider) => provider.kill(target, commandId)),
    writeFiles: (target, files) =>
      via(nameOf(target), (provider) => provider.writeFiles(target, files)),
    openInteractive: (target) =>
      cloudOnly(nameOf(target), SANDBOX_CALL.INTERACTIVE, cloud.openInteractive(target)),
    connectPty: (shell) => cloud.connectPty(shell),
    updateNetworkPolicy: (target, policy) =>
      via(nameOf(target), (provider) => provider.updateNetworkPolicy(target, policy)),
    snapshot: (target, expiresAfter) =>
      cloudOnly(nameOf(target), SANDBOX_CALL.SNAPSHOT, cloud.snapshot(target, expiresAfter)),
    touch: (name, bound) => via(name, (provider) => provider.touch(name, bound)),
  };
}

export function hostRoutedSandboxLayer<E, R>(
  cloud: Layer.Layer<Sandbox, E, R>,
): Layer.Layer<Sandbox, E, R | HostSandbox | DatabaseServices> {
  return Layer.effect(
    Sandbox,
    Effect.gen(function* () {
      return hostRoutedSandbox(
        yield* Sandbox,
        yield* HostSandbox,
        yield* Effect.context<DatabaseServices>(),
      );
    }),
  ).pipe(Layer.provide(cloud));
}
