import { Schema as EffectSchema } from "effect";
import { disabledServersSchema } from "../agents/agent-servers.js";
import { taskAssigneeIdSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";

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
  taskCount: EffectSchema.Int,
});

export type ManagerMembersAnswer = typeof managerMembersAnswerSchema.Type;
