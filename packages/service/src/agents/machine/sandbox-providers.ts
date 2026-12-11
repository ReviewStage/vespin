import type { DatabaseServices } from "@repo/database/core/query";
import { hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import {
  SANDBOX_CALL,
  Sandbox,
  type SandboxCall,
  type SandboxCreate,
  type SandboxError,
  type SandboxService,
  type SandboxTarget,
  SandboxUnavailable,
} from "@repo/sandbox";
import { DEFAULT_SANDBOX_PROVIDER, SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { Context, Effect, Layer, Option, Predicate } from "effect";
import { SandboxCredentialsInBox } from "../sandbox-firewall.js";
import { HostSandbox } from "./host-sandbox.js";

export type SandboxProviderRegistry = Readonly<Record<SandboxProviderKey, SandboxService>>;

export class SandboxProviders extends Context.Service<SandboxProviders, SandboxProviderRegistry>()(
  "@repo/service/SandboxProviders",
) {}

function nameOf(target: SandboxTarget): string {
  return Predicate.isString(target) ? target : target.name;
}

function providerOfName(context: Context.Context<DatabaseServices>) {
  const onHosts = new Set<string>();

  const of = (call: SandboxCall, name: string): Effect.Effect<SandboxProviderKey, SandboxError> => {
    if (onHosts.has(name)) return Effect.succeed(SANDBOX_PROVIDER.HOST);

    return hostSandboxNamed(name).pipe(
      Effect.map((row) =>
        Option.isSome(row) && row.value.desiredState !== HOST_SANDBOX_STATE.DELETED
          ? SANDBOX_PROVIDER.HOST
          : DEFAULT_SANDBOX_PROVIDER,
      ),
      Effect.tap((provider) =>
        Effect.sync(() => {
          if (provider === SANDBOX_PROVIDER.HOST) onHosts.add(name);
        }),
      ),
      Effect.provideContext(context),
      Effect.catch(() =>
        Effect.andThen(
          Effect.logWarning("a sandbox's provider could not be read"),
          Effect.fail(
            new SandboxUnavailable({ call, retryable: true, detail: "its provider was unread" }),
          ),
        ),
      ),
    );
  };

  const forget = (name: string) => Effect.sync(() => onHosts.delete(name));

  return { of, forget };
}

type ProviderOfName = ReturnType<typeof providerOfName>;

export function providedSandbox(
  providers: SandboxProviderRegistry,
  context: Context.Context<DatabaseServices>,
  providerOf: ProviderOfName = providerOfName(context),
): SandboxService {
  const via = <A>(
    call: SandboxCall,
    name: string,
    use: (provider: SandboxService) => Effect.Effect<A, SandboxError>,
  ) => Effect.flatMap(providerOf.of(call, name), (key) => use(providers[key]));

  const creating = <A>(
    call: SandboxCall,
    ask: SandboxCreate,
    use: (provider: SandboxService) => Effect.Effect<A, SandboxError>,
  ) => (ask.provider === undefined ? via(call, ask.name, use) : use(providers[ask.provider]));

  return {
    listTagged: (tag, value) =>
      Effect.zipWith(
        providers[SANDBOX_PROVIDER.VERCEL].listTagged(tag, value),
        providers[SANDBOX_PROVIDER.HOST].listTagged(tag, value),
        (inCloud, onHosts) => [...inCloud, ...onHosts],
      ),
    sessionsOf: (name) => via(SANDBOX_CALL.SESSIONS, name, (provider) => provider.sessionsOf(name)),
    get: (name) => via(SANDBOX_CALL.GET, name, (provider) => provider.get(name)),
    driveStands: (name) => via(SANDBOX_CALL.DRIVE, name, (provider) => provider.driveStands(name)),
    ownDriveStands: (name) =>
      via(SANDBOX_CALL.DRIVE, name, (provider) => provider.ownDriveStands(name)),
    resume: (name) => via(SANDBOX_CALL.GET, name, (provider) => provider.resume(name)),
    create: (ask) => creating(SANDBOX_CALL.CREATE, ask, (provider) => provider.create(ask)),
    getOrCreate: (ask, onCreate) =>
      creating(SANDBOX_CALL.GET_OR_CREATE, ask, (provider) => provider.getOrCreate(ask, onCreate)),
    delete: (name) => via(SANDBOX_CALL.DELETE, name, (provider) => provider.delete(name)),
    deleteDrive: (name) =>
      via(SANDBOX_CALL.DRIVE, name, (provider) => provider.deleteDrive(name)).pipe(
        Effect.tap(() => providerOf.forget(name)),
      ),
    stop: (target) => via(SANDBOX_CALL.STOP, nameOf(target), (provider) => provider.stop(target)),
    updateTags: (name, tags) =>
      via(SANDBOX_CALL.TAGS, name, (provider) => provider.updateTags(name, tags)),
    updatePorts: (name, ports) =>
      via(SANDBOX_CALL.PORTS, name, (provider) => provider.updatePorts(name, ports)),
    run: (target, ask) =>
      via(SANDBOX_CALL.RUN, nameOf(target), (provider) => provider.run(target, ask)),
    start: (target, ask) =>
      via(SANDBOX_CALL.CMD, nameOf(target), (provider) => provider.start(target, ask)),
    writeStdin: (target, commandId, text) =>
      via(SANDBOX_CALL.STDIN, nameOf(target), (provider) =>
        provider.writeStdin(target, commandId, text),
      ),
    commandExit: (target, commandId, within) =>
      via(SANDBOX_CALL.CMD, nameOf(target), (provider) =>
        provider.commandExit(target, commandId, within),
      ),
    commandStderrTail: (target, commandId, secrets) =>
      via(SANDBOX_CALL.LOGS, nameOf(target), (provider) =>
        provider.commandStderrTail(target, commandId, secrets),
      ),
    kill: (target, commandId) =>
      via(SANDBOX_CALL.KILL, nameOf(target), (provider) => provider.kill(target, commandId)),
    writeFiles: (target, files) =>
      via(SANDBOX_CALL.FS_WRITE, nameOf(target), (provider) => provider.writeFiles(target, files)),
    openInteractive: (target) =>
      via(SANDBOX_CALL.INTERACTIVE, nameOf(target), (provider) => provider.openInteractive(target)),
    connectPty: (shell) => providers[SANDBOX_PROVIDER.VERCEL].connectPty(shell),
    updateNetworkPolicy: (target, policy) =>
      via(SANDBOX_CALL.NETWORK_POLICY, nameOf(target), (provider) =>
        provider.updateNetworkPolicy(target, policy),
      ),
    snapshot: (target, expiresAfter) =>
      via(SANDBOX_CALL.SNAPSHOT, nameOf(target), (provider) =>
        provider.snapshot(target, expiresAfter),
      ),
    touch: (name, bound) =>
      via(SANDBOX_CALL.TOUCH, name, (provider) => provider.touch(name, bound)),
  };
}

class SandboxNames extends Context.Service<SandboxNames, ProviderOfName>()(
  "@repo/service/SandboxNames",
) {}

export function providedSandboxLayer<E, R>(
  vercel: Layer.Layer<Sandbox, E, R>,
): Layer.Layer<
  Sandbox | SandboxProviders | SandboxCredentialsInBox,
  E,
  R | HostSandbox | DatabaseServices
> {
  const providers = Layer.effect(
    SandboxProviders,
    Effect.gen(function* () {
      return {
        [SANDBOX_PROVIDER.VERCEL]: yield* Sandbox,
        [SANDBOX_PROVIDER.HOST]: yield* HostSandbox,
      } satisfies SandboxProviderRegistry;
    }),
  ).pipe(Layer.provide(vercel));

  const names = Layer.effect(
    SandboxNames,
    Effect.map(Effect.context<DatabaseServices>(), providerOfName),
  );

  const facade = Layer.effect(
    Sandbox,
    Effect.gen(function* () {
      return providedSandbox(
        yield* SandboxProviders,
        yield* Effect.context<DatabaseServices>(),
        yield* SandboxNames,
      );
    }),
  );

  const inBox = Layer.effect(
    SandboxCredentialsInBox,
    Effect.gen(function* () {
      const host = yield* HostSandbox;
      const providerOf = yield* SandboxNames;

      return {
        providerOf: (name) => providerOf.of(SANDBOX_CALL.NETWORK_POLICY, name),
        github: host.inBox.github,
        clones: host.inBox.clones,
      };
    }),
  );

  return Layer.mergeAll(facade, inBox).pipe(Layer.provideMerge(providers), Layer.provide(names));
}
