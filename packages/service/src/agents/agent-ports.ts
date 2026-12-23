import type { DatabaseServices } from "@repo/database/core/query";
import { taskKeyOfAgent } from "@repo/database/models/task-number-store";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { AGENT_PORTS_FORWARDING, type AgentPortsForwarding } from "@repo/features/contract";
import type {
  ListeningPortsAnswer,
  PortShareAnswer,
  SharedPortAnswer,
} from "@repo/features/listening-ports-wire";
import { SANDBOX_CAPABILITY, type SandboxError, type SandboxRegistry } from "@repo/sandbox";
import { Data, Effect, Predicate, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { PageLinks, type PageSandbox } from "../pages/page-links.js";
import { previewNameOfAgent, previewOrigin } from "../previews/preview-links.js";
import { withPlacedRecordedSandbox, withRecordedSandbox } from "./agent-sandbox-open.js";
import { SANDBOX_BROWSER } from "./browser/sandbox-browser.js";
import { runsInSandbox, sandboxLacks } from "./machine/in-sandbox.js";
import { isSandboxServicePort } from "./sandbox-port-proxy.js";
import { recordedSandboxBeat, recordedSandboxBeatReleased } from "./sandbox-use.js";
import { AgentSandbox, type AgentSandboxService } from "./terminal/agent-sandbox.js";
import { reachedAgentSession, sandboxOrUpstream } from "./terminal/sandbox-reach.js";

type PortsEffect<A> = Effect.Effect<A, HostedRefusal, AgentSandbox | DatabaseServices | PageLinks>;

type RoutedPortsEffect<A, R = AgentSandbox | DatabaseServices | PageLinks> = Effect.Effect<
  A,
  HostedRefusal | PortsUnrouted,
  R
>;

export class PortsUnrouted extends Data.TaggedError("PortsUnrouted") {}

export class PreviewLinksMissing extends Data.TaggedError("PreviewLinksMissing") {}

const cloudSession = (userId: string, id: string) =>
  Effect.map(reachedAgentSession(userId, id), (reached) =>
    reached.machine === AGENT_MACHINE.DEVICE ? undefined : reached.sessionId,
  );

const routedSession = (userId: string, id: string) =>
  Effect.gen(function* () {
    const reached = yield* reachedAgentSession(userId, id);

    if (sandboxLacks(reached.agent, SANDBOX_CAPABILITY.PORTS)) {
      return yield* new PortsUnrouted();
    }

    return runsInSandbox(reached.agent) ? reached.sessionId : undefined;
  });

const onRoutedSandbox = <A>(
  call: (sandbox: AgentSandboxService) => Effect.Effect<A, SandboxError>,
) =>
  Effect.gen(function* () {
    const ran = yield* Effect.result(call(yield* AgentSandbox));

    if (Result.isSuccess(ran)) return ran.success;

    if (Predicate.isTagged(ran.failure, "SandboxUnsupported")) return yield* new PortsUnrouted();

    return yield* sandboxOrUpstream(Effect.fail(ran.failure));
  });

const onSandbox = <A>(call: (sandbox: AgentSandboxService) => Effect.Effect<A, SandboxError>) =>
  Effect.gen(function* () {
    return yield* sandboxOrUpstream(call(yield* AgentSandbox));
  });

const linkOf = (userId: string, id: string, sandbox: PageSandbox) =>
  Effect.gen(function* () {
    const task = yield* hostedStoreOrUnavailable(taskKeyOfAgent(userId, id));

    return `${previewOrigin(sandbox, previewNameOfAgent(id, task))}/`;
  });

export interface PortsForward {
  readonly forwarding: AgentPortsForwarding;
  readonly forwarder: string;
}

export function listAgentPorts(
  userId: string,
  id: string,
): Effect.Effect<ListeningPortsAnswer, HostedRefusal, AgentSandbox | DatabaseServices> {
  return Effect.gen(function* () {
    const sessionId = yield* cloudSession(userId, id);

    if (sessionId === undefined) return { running: false, ports: [], labels: [] };

    return yield* onSandbox((sandbox) => sandbox.listeningPorts(sessionId));
  });
}

export function routedAgentPorts(
  userId: string,
  id: string,
): RoutedPortsEffect<ListeningPortsAnswer, AgentSandbox | DatabaseServices> {
  return Effect.gen(function* () {
    const sessionId = yield* routedSession(userId, id);

    if (sessionId === undefined) return { running: false, ports: [], labels: [] };

    return yield* onSandbox((sandbox) => sandbox.listeningPorts(sessionId));
  });
}

export function forwardedAgentPorts(
  userId: string,
  id: string,
  forward: PortsForward,
): Effect.Effect<
  ListeningPortsAnswer,
  HostedRefusal,
  AgentSandbox | DatabaseServices | SandboxRegistry
> {
  return Effect.gen(function* () {
    const sessionId = yield* cloudSession(userId, id);

    if (sessionId === undefined) return { running: false, ports: [], labels: [] };
    const beat = { kind: AGENT_SANDBOX_BEAT_KIND.FORWARD, holder: forward.forwarder };

    if (forward.forwarding === AGENT_PORTS_FORWARDING.OFF) {
      yield* withRecordedSandbox(sessionId, (sandboxName) =>
        recordedSandboxBeatReleased(sandboxName, beat),
      );
    }

    const answer = yield* onSandbox((sandbox) => sandbox.listeningPorts(sessionId));

    if (forward.forwarding === AGENT_PORTS_FORWARDING.ON && answer.running) {
      yield* withPlacedRecordedSandbox(sessionId, (sandboxName) =>
        recordedSandboxBeat(sandboxName, beat),
      );
    }

    return answer;
  });
}

export function shareAgentPort(
  userId: string,
  id: string,
  port: number,
): Effect.Effect<
  PortShareAnswer,
  HostedRefusal | PortsUnrouted | PreviewLinksMissing,
  AgentSandbox | DatabaseServices | PageLinks
> {
  return Effect.gen(function* () {
    if (isSandboxServicePort(port) || port === SANDBOX_BROWSER.DEVTOOLS_PORT) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const sessionId = yield* routedSession(userId, id);
    const { sandbox: links } = yield* PageLinks;

    if (links === undefined) return yield* new PreviewLinksMissing();

    if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.SANDBOX_STOPPED);
    const shared = yield* onRoutedSandbox((sandbox) => sandbox.share(sessionId, port));

    if (!shared) return yield* Effect.fail(HOSTED_REFUSAL.SANDBOX_STOPPED);

    return { url: yield* linkOf(userId, id, links) };
  });
}

export function unshareAgentPort(userId: string, id: string): RoutedPortsEffect<SharedPortAnswer> {
  return Effect.gen(function* () {
    const { sandbox: links } = yield* PageLinks;
    const sessionId = yield* routedSession(userId, id);

    if (sessionId !== undefined) yield* onRoutedSandbox((sandbox) => sandbox.unshare(sessionId));

    return { shared: null, shareable: links !== undefined };
  });
}

export function sharedAgentPort(userId: string, id: string): PortsEffect<SharedPortAnswer> {
  return Effect.gen(function* () {
    const { sandbox: links } = yield* PageLinks;
    const sessionId = yield* cloudSession(userId, id);

    if (links === undefined) return { shared: null, shareable: false };

    if (sessionId === undefined) return { shared: null, shareable: true };
    const port = yield* onSandbox((sandbox) => sandbox.shared(sessionId));

    if (port === null) return { shared: null, shareable: true };

    return { shared: { port, url: yield* linkOf(userId, id, links) }, shareable: true };
  });
}
