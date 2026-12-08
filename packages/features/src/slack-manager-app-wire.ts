import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const SLACK_MANAGER_APP_STANDING = {
  CREATED: "created",
  INSTALLED: "installed",
} as const;

export const SLACK_MANAGER_APP_FAILURE = {
  TOKEN_MISSING: "token_missing",
  TOKEN_REFUSED: "token_refused",
  SLACK_REFUSED: "slack_refused",
  SLACK_UNANSWERED: "slack_unanswered",
} as const;

export type SlackManagerAppFailure =
  (typeof SLACK_MANAGER_APP_FAILURE)[keyof typeof SLACK_MANAGER_APP_FAILURE];

export const slackManagerAppCreateRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  agentId: wireUuidSchema,
});

export type SlackManagerAppCreateRequest = typeof slackManagerAppCreateRequestSchema.Type;

const slackManagerAppSummarySchema = EffectSchema.Struct({
  appId: EffectSchema.String,
  state: literalsReadingUnknown(
    Object.values(SLACK_MANAGER_APP_STANDING),
    SLACK_MANAGER_APP_STANDING.CREATED,
  ),
});

export const slackManagerAppCreateAnswerSchema = EffectSchema.Struct({
  app: EffectSchema.NullOr(slackManagerAppSummarySchema),
  failure: EffectSchema.optionalKey(
    literalsReadingUnknown(
      Object.values(SLACK_MANAGER_APP_FAILURE),
      SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED,
    ),
  ),
});

export type SlackManagerAppCreateAnswer = typeof slackManagerAppCreateAnswerSchema.Type;
