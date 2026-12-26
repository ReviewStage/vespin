import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { portShareRequestSchema } from "@repo/features/listening-ports-wire";
import { FORWARD_PORT } from "@repo/features/sandbox-tunnel-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Predicate, Result, Schema } from "effect";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type UnparsedWireValue,
  type WireRecord,
} from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import type { PageLinks } from "../pages/page-links.js";
import {
  type PortsUnrouted,
  type PreviewLinksMissing,
  routedAgentPorts,
  shareAgentPort,
  sharedAgentPort,
  unshareAgentPort,
} from "./agent-ports.js";
import { agentToolRejected } from "./agent-tools.js";
import type { AgentSandbox } from "./terminal/agent-sandbox.js";

const PORT_TOOL_REFUSAL = {
  UNREADABLE_SHARE:
    `Not shared: give a port from ${FORWARD_PORT.MIN} to ${FORWARD_PORT.MAX}, as ` +
    `${AGENT_TOOL.LIST_PORTS} lists them, or null to stop sharing.`,
  STOPPED: "Not shared: the sandbox is not running, so no link can open on it.",
  NO_PREVIEW_LINKS: "Not shared: this deployment has no preview links.",
  SERVICE_PORT:
    "Not shared: that port is one the sandbox keeps for its own service. Share the port your app listens on.",
  SNAPSHOT_GONE: "Not run: the sandbox's snapshot is gone, so nothing in it can be reached.",
  UNREACHED: "Not run: the sandbox is not one you may reach.",
  UNAVAILABLE: "Not run: the sandbox could not be reached just now. The call may be made again.",
  UNROUTED:
    "Not shared: ports and preview links aren't available yet on the Mac you run on, so no link can open on it.",
  UNROUTED_LIST:
    "Not listed: ports and preview links aren't available yet on the Mac you run on, so no port can be shared from it.",
  UNROUTED_MEMBER:
    "Not shared: ports and preview links aren't available yet on that agent's machine, so no link can open on it.",
  UNROUTED_MEMBER_LIST:
    "Not listed: ports and preview links aren't available yet on that agent's machine, so no port can be shared from it.",
} as const;

const REFUSAL_WORDS = new Map<HostedRefusal["error"], string>([
  [HOSTED_API_ERROR.SANDBOX_STOPPED, PORT_TOOL_REFUSAL.STOPPED],
  [HOSTED_API_ERROR.INVALID_REQUEST, PORT_TOOL_REFUSAL.SERVICE_PORT],
  [HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE, PORT_TOOL_REFUSAL.SNAPSHOT_GONE],
  [HOSTED_API_ERROR.NOT_FOUND, PORT_TOOL_REFUSAL.UNREACHED],
  [HOSTED_API_ERROR.NOT_PERMITTED, PORT_TOOL_REFUSAL.UNREACHED],
  [HOSTED_API_ERROR.AGENT_RETIRED, PORT_TOOL_REFUSAL.UNREACHED],
]);

const LIST_PORTS_INPUT = Schema.Struct({});

const SHARE_PORT_INPUT = Schema.Struct({
  port: describeWire(
    Schema.NullOr(portShareRequestSchema.fields.port),
    `The port to share, one a server listens on as ${AGENT_TOOL.LIST_PORTS} lists them; null to ` +
      "stop sharing.",
  ),
});

const readShareAsked = Schema.decodeUnknownResult(SHARE_PORT_INPUT);

const LIST_PORTS_WORDS =
  "List the TCP ports a server listens on in your own sandbox, such as a dev server you " +
  "started, the lowest first, each labeled with what serves it where that could be read";

export const LIST_PORTS_TOOL = {
  name: AGENT_TOOL.LIST_PORTS,
  description:
    `${LIST_PORTS_WORDS}, to choose one to share with ${AGENT_TOOL.SHARE_PORT}, ` +
    "and the port shared now with its link, null where none is, or left out where it could not be read.",
  inputSchema: LIST_PORTS_INPUT,
} as const;

const UNSHARED_LIST_PORTS_TOOL = {
  ...LIST_PORTS_TOOL,
  description: `${LIST_PORTS_WORDS}.`,
} as const;

export function listPortsToolOf(previewLinks: boolean) {
  return previewLinks ? LIST_PORTS_TOOL : UNSHARED_LIST_PORTS_TOOL;
}

export const SHARE_PORT_TOOL = {
  name: AGENT_TOOL.SHARE_PORT,
  description:
    "Share a port of your own sandbox by a link, so the developer can open a running app, " +
    "such as a dev server you started, from their own browser: a member of your workspace " +
    "who can reach you opens it signed in. One port is shared at a time: " +
    "sharing another replaces the first, and the link lives only while your sandbox runs. " +
    "Pass null to stop sharing.",
  inputSchema: SHARE_PORT_INPUT,
} as const;

export interface PortsReach {
  readonly db: MemberDatabase;
  readonly agentId: string;
}

type UnroutedWords =
  | typeof PORT_TOOL_REFUSAL.UNROUTED
  | typeof PORT_TOOL_REFUSAL.UNROUTED_LIST
  | typeof PORT_TOOL_REFUSAL.UNROUTED_MEMBER
  | typeof PORT_TOOL_REFUSAL.UNROUTED_MEMBER_LIST;

function refusalWords(
  refusal: HostedRefusal | PortsUnrouted | PreviewLinksMissing,
  unrouted: UnroutedWords,
): string {
  if (Predicate.isTagged(refusal, "PreviewLinksMissing")) return PORT_TOOL_REFUSAL.NO_PREVIEW_LINKS;

  if ("_tag" in refusal) return unrouted;

  return REFUSAL_WORDS.get(refusal.error) ?? PORT_TOOL_REFUSAL.UNAVAILABLE;
}

function answered<A extends object>(
  operation: Effect.Effect<
    A,
    HostedRefusal | PortsUnrouted | PreviewLinksMissing,
    AgentSandbox | DatabaseServices | PageLinks
  >,
  unrouted: UnroutedWords,
): Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks> {
  return operation.pipe(
    Effect.map((answer) => ({ status: ACTION_RESULT_STATUS.ACCEPTED, ...answer })),
    Effect.catch((refusal) => Effect.succeed(agentToolRejected(refusalWords(refusal, unrouted)))),
  );
}

const SHARE_UNREAD = {
  note: "Whether a port is shared could not be read just now. The call may be made again.",
} as const;

function listedWithShare(reach: PortsReach, unrouted: UnroutedWords) {
  return answered(
    Effect.zipWith(
      routedAgentPorts(reach.db, reach.agentId),
      sharedAgentPort(reach.db, reach.agentId).pipe(
        Effect.catch((refusal) =>
          Effect.as(
            Effect.logWarning(`a port's share was not read: ${refusal.error}`),
            SHARE_UNREAD,
          ),
        ),
      ),
      (listed, shared) => ({ ...listed, ...shared }),
    ),
    unrouted,
  );
}

export function runListPorts(
  reach: PortsReach,
): Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks> {
  return listedWithShare(reach, PORT_TOOL_REFUSAL.UNROUTED_LIST);
}

export function runListPortsShared(
  reach: PortsReach,
): Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks> {
  return listedWithShare(reach, PORT_TOOL_REFUSAL.UNROUTED_MEMBER_LIST);
}

function sharedPortAnswered(
  reach: PortsReach,
  input: UnparsedWireValue,
  unrouted: UnroutedWords,
): Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks> {
  const asked = readShareAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(PORT_TOOL_REFUSAL.UNREADABLE_SHARE));
  }

  const { port } = asked.success;

  if (port === null) {
    return answered(unshareAgentPort(reach.db, reach.agentId), unrouted);
  }

  return answered(
    Effect.map(shareAgentPort(reach.db, reach.agentId, port), ({ url }) => ({ port, url })),
    unrouted,
  );
}

export function runSharePort(
  reach: PortsReach,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks> {
  return sharedPortAnswered(reach, input, PORT_TOOL_REFUSAL.UNROUTED);
}

export function runMemberSharePort(
  reach: PortsReach,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks> {
  return sharedPortAnswered(reach, input, PORT_TOOL_REFUSAL.UNROUTED_MEMBER);
}
