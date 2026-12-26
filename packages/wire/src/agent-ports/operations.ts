import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  listeningPortsAnswerSchema,
  portShareAnswerSchema,
  portShareRequestSchema,
  sharedPortAnswerSchema,
} from "./listening-ports-wire.js";

export const AGENT_PORTS_FORWARDING = {
  ON: "on",
  OFF: "off",
} as const;

export type AgentPortsForwarding =
  (typeof AGENT_PORTS_FORWARDING)[keyof typeof AGENT_PORTS_FORWARDING];

const FORWARDER_MAX_CHARS = 64;

const PORTS_PATH = `${AGENTS_PATH}/{id}/ports` as const;

const SHARE_PATH = `${PORTS_PATH}/share` as const;

const SHARE_BODY_BYTES = 256;

const PORTS_REFUSALS = [
  HOSTED_API_ERROR.NOT_FOUND,
  HOSTED_API_ERROR.NOT_PERMITTED,
  HOSTED_API_ERROR.AGENT_RETIRED,
  HOSTED_API_ERROR.SANDBOX_SNAPSHOT_GONE,
  HOSTED_API_ERROR.UPSTREAM_ERROR,
] as const;

const agentParamsSchema = EffectSchema.Struct({ id: EffectSchema.String });

const portsQuerySchema = EffectSchema.Struct({
  ...agentParamsSchema.fields,
  forwarding: EffectSchema.optionalKey(
    EffectSchema.Literals(Object.values(AGENT_PORTS_FORWARDING)),
  ),
  forwarder: EffectSchema.optionalKey(
    EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(FORWARDER_MAX_CHARS)),
  ),
});

const SINCE = 36;

export const agentPortOperations = [
  query({
    name: "agentPorts.list",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: PORTS_PATH,
    input: portsQuerySchema,
    output: listeningPortsAnswerSchema,
    refuses: PORTS_REFUSALS,
    expose: {
      agentTool: {
        name: "list_ports",
        description:
          "List the TCP ports a server listens on in your own sandbox, such as a dev server you started, the lowest first, each labeled with what serves it where that could be read, to choose one to share with share_port, and the port shared now with its link, null where none is, or left out where it could not be read.",
      },
      cli: {
        command: ["agent", "ports"],
        description:
          "List the ports a server listens on in an agent's cloud sandbox, each with what serves it, and the one shared by link",
        flagByInput: {
          id: CLI_INPUT.AGENT,
        },
      },
      memberTool: {
        name: "list_agent_ports",
        description:
          "List the TCP ports a server listens on in the cloud sandbox of a coding agent the member can see, by its id, such as a dev server it started, the lowest first, and the port it shares by link now, if any, with that link, to choose one to share with share_agent_port. A sandbox that is not running is never woken: it answers running false with no ports, as does an agent on a Mac outside a VM, while an agent in a VM on a Mac is refused, since its ports can't be reached yet.",
      },
    },
  }),
  mutation({
    name: "agentPorts.share",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: SHARE_PATH,
    input: exactBodyInput(agentParamsSchema, portShareRequestSchema),
    output: portShareAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SHARE_BODY_BYTES,
    refuses: [...PORTS_REFUSALS, HOSTED_API_ERROR.SANDBOX_STOPPED],
    expose: {
      agentTool: {
        name: "share_port",
        description:
          "Share a port of your own sandbox by a link, so the developer can open a running app, such as a dev server you started, from their own browser: a member of your workspace who can reach you opens it signed in. One port is shared at a time: sharing another replaces the first, and the link lives only while your sandbox runs. Pass null to stop sharing.",
      },
      cli: {
        command: ["agent", "share"],
        description:
          "Share a port of an agent's running cloud sandbox by public link, show the link, or stop sharing",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.port": {
            name: "port",
            description: "The port to share, replacing any shared before",
          },
        },
      },
      memberTool: {
        name: "share_agent_port",
        description:
          "Share a port of the cloud sandbox of a coding agent the member can see, by its id, by a link, so a running app, such as a dev server it started, opens from a browser, as the member's Share would: a member of the agent's workspace who can reach it opens it signed in. One port is shared at a time: sharing another replaces the first, and the link lives only while the sandbox runs; a sandbox that is not running is refused, never woken. Pass null to stop sharing. list_agent_ports reads the link back.",
      },
    },
  }),
  mutation({
    name: "agentPorts.unshare",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: SHARE_PATH,
    input: agentParamsSchema,
    output: sharedPortAnswerSchema,
    refuses: PORTS_REFUSALS,
  }),
  query({
    name: "agentPorts.shared",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: SHARE_PATH,
    input: agentParamsSchema,
    output: sharedPortAnswerSchema,
    refuses: PORTS_REFUSALS,
  }),
] as const;
