import { Schema as EffectSchema } from "effect";
import { workspaceIdSchema } from "../tasks/task-wire.js";

export const SLACK_MEMBER_TOKEN_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const slackMemberTokenRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const slackMemberTokenAnswerSchema = EffectSchema.Struct({
  connected: EffectSchema.Boolean,
  throughAgents: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type SlackMemberTokenAnswer = typeof slackMemberTokenAnswerSchema.Type;

export const slackMemberTokenConnectAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});
