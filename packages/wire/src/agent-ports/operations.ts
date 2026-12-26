import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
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
