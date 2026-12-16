import { type HostedAgentPortsClient, webSocketOrigin } from "@repo/features";
import { AGENT_PORTS_FORWARDING } from "@repo/features/contract";
import {
  PORT_FORWARD_STATE,
  type PortForwarding,
  type PortForwardingAnswer,
} from "@repo/features/port-forward-acts";
import { type ForwardedPort, forwardPort } from "@repo/features/port-forward-tunnel";
import type { ListenOnLoopback, OpenTerminalSocket } from "@repo/features/relay-socket";
import { carried, GATEWAY_EVENT } from "@repo/gateway";
import { Duration, Effect, Exit, Schedule, Scope, Semaphore } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import type { PORT_FORWARD_ACTS } from "./contract/index.js";
import { ActRefused, type HostActTable } from "./host-acts.js";
import type { HOST_PLATFORM_CONCERN, PlatformConcernMethods } from "./host-concerns.js";
import type { HostKernel } from "./host-kernel.js";
import type { RunMode } from "./run-mode.js";

const PORT_FORWARD = {
  LOOK_EVERY: Duration.seconds(3),
  FORWARDER_BYTES: 16,
} as const;

type PortForwardClient = Pick<HostedAgentPortsClient, "list" | "share" | "unshare" | "shared">;

export interface PortForwardsDependencies {
  kernel: Pick<HostKernel, "hostedServiceBaseUrl" | "emit"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive" | "credential">;
  client: PortForwardClient;
  openSocket: OpenTerminalSocket;
  listen: ListenOnLoopback;
}

export interface PortForwardsComposer extends Composer {
  readonly acts: HostActTable<typeof PORT_FORWARD_ACTS>;
  readonly reset: Effect.Effect<void>;
}

interface Forward {
  readonly forwarded: ForwardedPort;
  readonly scope: Scope.Closeable;
}

interface SharedLink {
  readonly port: number;
  readonly url: string;
}

const SHARE_READ = {
  UNREAD: "unread",
  READ: "read",
} as const;

type ShareStanding =
  | { readonly read: typeof SHARE_READ.UNREAD }
  | { readonly read: typeof SHARE_READ.READ; readonly shared?: SharedLink };

interface Forwarding {
  readonly agentId: string;
  readonly scope: Scope.Closeable;
  running: boolean;
  readonly chosen: Set<number>;
  listed: readonly number[];
  readonly forwards: Map<number, Forward>;
  labels: ReadonlyMap<number, string>;
  share: ShareStanding;
  shareable: boolean;
  shareMoves: number;
}

const OFF: PortForwardingAnswer = { on: false, running: false, ports: [] };

function ends(current: Forwarding): boolean {
  return !current.running || current.chosen.size === 0;
}

function shareRead(shared: SharedLink | null): ShareStanding {
  return shared === null ? { read: SHARE_READ.READ } : { read: SHARE_READ.READ, shared };
}

function sharedLink(current: Forwarding): SharedLink | undefined {
  return current.share.read === SHARE_READ.READ ? current.share.shared : undefined;
}

export function composePortForwards(
  dependencies: PortForwardsDependencies,
): Effect.Effect<PortForwardsComposer, never, Scope.Scope | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const { kernel, account, client, openSocket, listen } = dependencies;
    const lifetimeScope = yield* Effect.scope;
    const http = yield* HttpClient.HttpClient;
    const socketOrigin = webSocketOrigin(kernel.hostedServiceBaseUrl);

    const forwarder = Array.from(
      crypto.getRandomValues(new Uint8Array(PORT_FORWARD.FORWARDER_BYTES)),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");

    const gate = () => kernel.runMode.sendsNetwork && account.capabilitiesActive();
    let forwarding: Forwarding | undefined;
    let toldText = JSON.stringify(null);
    const oneAtATime = (yield* Semaphore.make(1)).withPermits(1);

    const tell = Effect.sync(() => {
      const told: PortForwarding =
        forwarding === undefined
          ? null
          : { agentId: forwarding.agentId, ...standing(forwarding.agentId) };

      const text = JSON.stringify(told);

      if (text === toldText) return;
      toldText = text;
      kernel.emit(GATEWAY_EVENT.PORT_FORWARDS_CHANGED, carried(told));
    });

    const withHttp = <A, E>(call: Effect.Effect<A, E, HttpClient.HttpClient>) =>
      Effect.provideService(call, HttpClient.HttpClient, http);

    const forwarded = (current: Forwarding, port: number) =>
      Effect.gen(function* () {
        const scope = yield* Scope.fork(current.scope);

        const forwarded = yield* Scope.provide(
          forwardPort(
            { socketOrigin, credential: account.credential, openSocket, listen },
            { agentId: current.agentId, port },
            tell,
          ),
          scope,
        );

        return { forwarded, scope } satisfies Forward;
      });

    const look = (current: Forwarding) =>
      Effect.gen(function* () {
        const answer = yield* withHttp(
          client.list(current.agentId, { forwarding: AGENT_PORTS_FORWARDING.ON, forwarder }),
        );

        if ("failure" in answer) return false;

        if (current.running && !answer.running) {
          current.running = false;

          return true;
        }

        current.running = answer.running;
        current.listed = answer.ports;
        current.labels = new Map((answer.labels ?? []).map(({ port, label }) => [port, label]));
        const read = new Set(answer.ports);

        for (const port of [...current.chosen]) {
          if (!read.has(port)) current.chosen.delete(port);
        }

        for (const port of [...current.forwards.keys()]) {
          if (!read.has(port) || !current.chosen.has(port)) yield* letPortGo(current, port);
        }

        for (const port of answer.ports) {
          if (current.chosen.has(port) && !current.forwards.has(port))
            current.forwards.set(port, yield* forwarded(current, port));
        }

        if (answer.running) {
          const moves = current.shareMoves;
          const read = yield* withHttp(client.shared(current.agentId));

          if (!("failure" in read) && moves === current.shareMoves) {
            current.share = shareRead(read.shared);
            current.shareable = read.shareable !== false;
          }
        }

        yield* tell;

        return ends(current);
      });

    const letPortGo = (current: Forwarding, port: number) =>
      Effect.suspend(() => {
        const forward = current.forwards.get(port);
        current.forwards.delete(port);

        return forward === undefined ? Effect.void : Scope.close(forward.scope, Exit.void);
      });

    const unheld = (ending: Forwarding) =>
      Effect.asVoid(
        withHttp(
          client.list(ending.agentId, { forwarding: AGENT_PORTS_FORWARDING.OFF, forwarder }),
        ),
      );

    const unshared = (ending: Forwarding) =>
      Effect.gen(function* () {
        if (sharedLink(ending) === undefined) return;
        const answer = yield* withHttp(client.unshare(ending.agentId));

        if ("failure" in answer)
          yield* Effect.logWarning(
            `port-forwards: a shared link was not closed (${answer.failure})`,
          );
      });

    const letGo = (closeLink: boolean) =>
      Effect.suspend(() => {
        const ending = forwarding;
        forwarding = undefined;

        return ending === undefined
          ? Effect.void
          : (closeLink ? unshared(ending) : Effect.void).pipe(
              Effect.andThen(Scope.close(ending.scope, Exit.void)),
              Effect.andThen(unheld(ending)),
              Effect.andThen(tell),
            );
      });

    const turnOff = letGo(false);

    const released = (current: Forwarding) =>
      oneAtATime(
        Effect.suspend(() => (forwarding === current && ends(current) ? turnOff : Effect.void)),
      );

    const turnOn = (agentId: string) =>
      Effect.gen(function* () {
        if (forwarding?.agentId === agentId) return forwarding;
        yield* turnOff;

        const current: Forwarding = {
          agentId,
          scope: yield* Scope.fork(lifetimeScope),
          running: false,
          chosen: new Set(),
          listed: [],
          forwards: new Map(),
          labels: new Map(),
          share: { read: SHARE_READ.UNREAD },
          shareable: false,
          shareMoves: 0,
        };

        forwarding = current;

        const followed = oneAtATime(look(current)).pipe(
          Effect.flatMap((ended) =>
            ended ? Effect.asVoid(Effect.forkIn(released(current), lifetimeScope)) : Effect.void,
          ),
        );

        yield* Effect.forkIn(
          Effect.sleep(PORT_FORWARD.LOOK_EVERY).pipe(
            Effect.andThen(Effect.repeat(followed, Schedule.spaced(PORT_FORWARD.LOOK_EVERY))),
          ),
          current.scope,
        );

        return current;
      });

    const standing = (agentId: string): PortForwardingAnswer => {
      if (forwarding?.agentId !== agentId) return OFF;
      const { labels, forwards, listed } = forwarding;
      const shared = sharedLink(forwarding);
      const ports = [...new Set([...listed, ...forwards.keys()])].sort((a, b) => a - b);

      return {
        on: true,
        running: forwarding.running,
        ...(shared !== undefined && { shared }),
        ...(!forwarding.shareable && { shareable: false }),
        ports: ports.map((port) => {
          const label = labels.get(port);
          const served = label === undefined ? {} : { label };
          const forward = forwards.get(port)?.forwarded;

          if (forward === undefined) return { port, state: PORT_FORWARD_STATE.OFF, ...served };

          if (forward.localPort === undefined) {
            return { port: forward.port, state: PORT_FORWARD_STATE.UNAVAILABLE, ...served };
          }

          const state = forward.connected
            ? PORT_FORWARD_STATE.CONNECTED
            : PORT_FORWARD_STATE.LISTENING;

          return { port: forward.port, localPort: forward.localPort, state, ...served };
        }),
      };
    };

    const methods: PlatformConcernMethods<typeof HOST_PLATFORM_CONCERN.PORT_FORWARDS> = {};

    const acts: HostActTable<typeof PORT_FORWARD_ACTS> = {
      PORT_FORWARD_SET: ({ agentId, port, on }) =>
        oneAtATime(
          Effect.gen(function* () {
            if (!on) {
              const current = forwarding;

              if (current?.agentId !== agentId) return standing(agentId);
              current.chosen.delete(port);
              yield* letPortGo(current, port);
              yield* current.chosen.size === 0 ? turnOff : tell;

              return standing(agentId);
            }

            if (!gate()) return yield* Effect.fail(new ActRefused({}));
            const current = yield* turnOn(agentId);
            current.chosen.add(port);
            yield* look(current);

            if (!current.forwards.has(port)) current.chosen.delete(port);
            yield* ends(current) ? turnOff : tell;

            return standing(agentId);
          }),
        ),
      PORT_SHARE_SET: ({ agentId, port }) =>
        oneAtATime(
          Effect.gen(function* () {
            const current = forwarding;

            if (current?.agentId !== agentId || !gate())
              return yield* Effect.fail(new ActRefused({}));

            if (port === null) {
              const answer = yield* withHttp(client.unshare(agentId));

              if ("failure" in answer) return yield* Effect.fail(new ActRefused({}));
              current.share = shareRead(null);
              current.shareable = answer.shareable !== false;
            } else {
              const answer = yield* withHttp(client.share(agentId, port));

              if ("failure" in answer) return yield* Effect.fail(new ActRefused({}));
              current.share = shareRead({ port, url: answer.url });
              current.shareable = true;
            }

            current.shareMoves++;
            yield* tell;

            return standing(agentId);
          }),
        ),
    };

    return { methods, acts, lifetime: Effect.void, reset: oneAtATime(letGo(true)) };
  });
}
