import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView } from "./hosted-failure.js";
import { portShareRequestSchema } from "./listening-ports-wire.js";

export const PORT_FORWARD_STATE = {
  LISTENING: "listening",
  CONNECTED: "connected",
  UNAVAILABLE: "unavailable",
  OFF: "off",
} as const;

export const portForwardSetParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  port: EffectSchema.Int,
  on: EffectSchema.Boolean,
});

export const portShareSetParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  port: EffectSchema.NullOr(EffectSchema.Int),
});

const forwardedPortSchema = EffectSchema.Struct({
  port: EffectSchema.Int,
  localPort: EffectSchema.optional(EffectSchema.Int),
  state: EffectSchema.Literals(Object.values(PORT_FORWARD_STATE)),
  label: EffectSchema.optional(EffectSchema.String),
});

export const portForwardingAnswerSchema = EffectSchema.Struct({
  on: EffectSchema.Boolean,
  running: EffectSchema.Boolean,
  ports: EffectSchema.Array(forwardedPortSchema),
  shared: EffectSchema.optional(
    EffectSchema.Struct({ port: EffectSchema.Int, url: EffectSchema.String }),
  ),
  shareable: EffectSchema.optional(EffectSchema.Boolean),
});

export type PortForwardingAnswer = typeof portForwardingAnswerSchema.Type;

export const portForwardingSchema = EffectSchema.NullOr(
  EffectSchema.Struct({
    agentId: EffectSchema.NonEmptyString,
    ...portForwardingAnswerSchema.fields,
  }),
);

export type PortForwarding = typeof portForwardingSchema.Type;

export const agentPortsParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
});

export const agentPortShareParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  ...portShareRequestSchema.fields,
});

export const agentPortsAnswerViewSchema = answerView(operationsContract.agentPorts.list);

export type AgentPortsAnswerView = typeof agentPortsAnswerViewSchema.Type;

export const agentSharedPortAnswerViewSchema = answerView(operationsContract.agentPorts.shared);

export type AgentSharedPortAnswerView = typeof agentSharedPortAnswerViewSchema.Type;

export const agentPortShareAnswerViewSchema = answerView(operationsContract.agentPorts.share);

export const agentPortUnshareAnswerViewSchema = answerView(operationsContract.agentPorts.unshare);
