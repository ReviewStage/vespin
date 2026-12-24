import { Schema as EffectSchema } from "effect";
import { disabledServersSchema } from "./agent-wire.js";
import { wireUuidSchema } from "./service-wire.js";
import { taskAssigneeIdSchema } from "./task-wire.js";

export const managerMemberAddRequestSchema = EffectSchema.Struct({
  userId: taskAssigneeIdSchema,
});

export const managerServersSchema = EffectSchema.Struct({
  allowedServers: disabledServersSchema,
});

export type ManagerServersAnswer = typeof managerServersSchema.Type;

export const managerMembersAnswerSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  members: EffectSchema.Array(
    EffectSchema.Struct({ userId: EffectSchema.String, owner: EffectSchema.Boolean }),
  ),
});

export type ManagerMembersAnswer = typeof managerMembersAnswerSchema.Type;
