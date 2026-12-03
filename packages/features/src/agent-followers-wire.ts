import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "./service-wire.js";
import { taskAssigneeIdSchema, taskTxidSchema } from "./task-wire.js";

const agentFollowerSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  owner: EffectSchema.Boolean,
  machines: EffectSchema.Boolean,
});

export type AgentFollowerWire = typeof agentFollowerSchema.Type;

export const agentFollowerAddRequestSchema = EffectSchema.Struct({
  userId: taskAssigneeIdSchema,
});

export const agentFollowerMachinesRequestSchema = EffectSchema.Struct({
  machines: EffectSchema.Boolean,
});

export const agentFollowersAnswerSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  followers: EffectSchema.Array(agentFollowerSchema),
  txid: EffectSchema.optionalKey(taskTxidSchema),
});

export type AgentFollowersAnswer = typeof agentFollowersAnswerSchema.Type;
