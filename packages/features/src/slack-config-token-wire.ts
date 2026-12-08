import { Schema as EffectSchema } from "effect";
import { workspaceIdSchema } from "./task-wire.js";

export const SLACK_CONFIG_TOKEN_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const SLACK_CONFIG_TOKEN_APPS_URL = "https://api.slack.com/apps";

const SLACK_CONFIG_TOKEN_BOUNDS = {
  MIN_TOKEN_CHARS: 20,
  MAX_TOKEN_CHARS: 1_024,
} as const;

const pastedConfigTokenSchema = EffectSchema.Trim.check(
  EffectSchema.isMinLength(SLACK_CONFIG_TOKEN_BOUNDS.MIN_TOKEN_CHARS),
  EffectSchema.isMaxLength(SLACK_CONFIG_TOKEN_BOUNDS.MAX_TOKEN_CHARS),
  EffectSchema.isPattern(/^\S+$/u),
);

export const slackConfigTokenRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const slackConfigTokenSaveRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  accessToken: pastedConfigTokenSchema,
  refreshToken: pastedConfigTokenSchema,
});

export type SlackConfigTokenSaveRequest = typeof slackConfigTokenSaveRequestSchema.Type;

export const slackConfigTokenAnswerSchema = EffectSchema.Struct({
  saved: EffectSchema.Boolean,
});

export type SlackConfigTokenAnswer = typeof slackConfigTokenAnswerSchema.Type;
