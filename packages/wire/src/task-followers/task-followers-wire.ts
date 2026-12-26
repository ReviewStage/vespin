import { Schema as EffectSchema } from "effect";
import { taskFollowerSchema } from "../task-follower.js";
import { taskAssigneeIdSchema, taskTxidSchema } from "../tasks/task-wire.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const taskFollowerAddRequestSchema = EffectSchema.Struct({
  userId: taskAssigneeIdSchema,
});

export const taskFollowerMachinesRequestSchema = EffectSchema.Struct({
  machines: EffectSchema.Boolean,
});

export const taskFollowersAnswerSchema = EffectSchema.Struct({
  taskId: wireUuidSchema,
  followers: EffectSchema.Array(taskFollowerSchema),
  txid: EffectSchema.optionalKey(taskTxidSchema),
});

export type TaskFollowersAnswer = typeof taskFollowersAnswerSchema.Type;
