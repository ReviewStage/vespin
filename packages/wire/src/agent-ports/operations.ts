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
