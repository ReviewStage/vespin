import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

const SLACK_MANAGER_APP_STANDING = {
  CREATED: "created",
  INSTALLED: "installed",
} as const;

export const SLACK_MANAGER_APP_ROW_STATE = {
  NONE: "none",
  ...SLACK_MANAGER_APP_STANDING,
} as const;

export type SlackManagerAppRowState =
  (typeof SLACK_MANAGER_APP_ROW_STATE)[keyof typeof SLACK_MANAGER_APP_ROW_STATE];

export const SLACK_MANAGER_APP_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const SLACK_MANAGER_APP_FAILURE = {
  TOKEN_MISSING: "token_missing",
  TOKEN_REFUSED: "token_refused",
  SLACK_REFUSED: "slack_refused",
  NAME_REFUSED: "name_refused",
  SLACK_UNANSWERED: "slack_unanswered",
} as const;

export type SlackManagerAppFailure =
  (typeof SLACK_MANAGER_APP_FAILURE)[keyof typeof SLACK_MANAGER_APP_FAILURE];

export const SLACK_MANAGER_HANDLE_MAX_CHARS = 35;

const REQUESTED_HANDLE_MAX_CHARS = 80;

const SLACK_USERNAME_MAX_CHARS = 21;

const NAME_SEPARATORS = /[\s._-]+/gu;

function slackNameKey(name: string, maxChars: number): string {
  return name.trim().toLowerCase().slice(0, maxChars).replace(NAME_SEPARATORS, "-");
}

export function slackHandleClashingChannel(
  handle: string,
  channelNames: readonly string[],
): string | undefined {
  const key = slackNameKey(handle, SLACK_USERNAME_MAX_CHARS);

  if (key === "") return undefined;

  return channelNames.find((name) => slackNameKey(name, name.length) === key);
}

const SLACK_APP_REDIRECT_URL = "https://slack.com/app_redirect";

export function slackManagerAppUrl(appId: string, teamId: string): string {
  const url = new URL(SLACK_APP_REDIRECT_URL);
  url.searchParams.set("app", appId);
  url.searchParams.set("team", teamId);

  return url.toString();
}

const slackManagerAppRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  agentId: wireUuidSchema,
});

export const slackManagerAppRenameRequestSchema = EffectSchema.Struct({
  ...slackManagerAppRequestSchema.fields,
  handle: EffectSchema.String.check(
    EffectSchema.isTrimmed(),
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(REQUESTED_HANDLE_MAX_CHARS),
  ),
});

export const slackManagerAppCreateRequestSchema = EffectSchema.Struct({
  ...slackManagerAppRequestSchema.fields,
  handle: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(REQUESTED_HANDLE_MAX_CHARS)),
  ),
});

const slackManagerAppSummarySchema = EffectSchema.Struct({
  appId: EffectSchema.String,
  state: literalsReadingUnknown(
    Object.values(SLACK_MANAGER_APP_STANDING),
    SLACK_MANAGER_APP_STANDING.CREATED,
  ),
});

const failureFields = {
  failure: EffectSchema.optionalKey(
    literalsReadingUnknown(
      Object.values(SLACK_MANAGER_APP_FAILURE),
      SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED,
    ),
  ),
};

export const slackManagerAppCreateAnswerSchema = EffectSchema.Struct({
  app: EffectSchema.NullOr(slackManagerAppSummarySchema),
  ...failureFields,
});

export type SlackManagerAppCreateAnswer = typeof slackManagerAppCreateAnswerSchema.Type;

export const slackManagerAppInstallUrlAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.NullOr(EffectSchema.String),
  ...failureFields,
});

export type SlackManagerAppInstallUrlAnswer = typeof slackManagerAppInstallUrlAnswerSchema.Type;

export const slackManagerAppRenameAnswerSchema = EffectSchema.Struct({
  handle: EffectSchema.NullOr(EffectSchema.String),
  clashingChannel: EffectSchema.optionalKey(EffectSchema.String),
  ...failureFields,
});

export type SlackManagerAppRenameAnswer = typeof slackManagerAppRenameAnswerSchema.Type;

export const slackManagerAppInstallOpenedSchema = EffectSchema.Struct(failureFields);

export const slackManagerAppListRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

const slackManagerAppRowSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  title: EffectSchema.NullOr(EffectSchema.String),
  state: literalsReadingUnknown(
    Object.values(SLACK_MANAGER_APP_ROW_STATE),
    SLACK_MANAGER_APP_ROW_STATE.CREATED,
  ),
  defaultHandle: EffectSchema.optionalKey(EffectSchema.String),
  handle: EffectSchema.optionalKey(EffectSchema.String),
  slackUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type SlackManagerAppRow = typeof slackManagerAppRowSchema.Type;

export const slackManagerAppListAnswerSchema = EffectSchema.Struct({
  managers: EffectSchema.Array(slackManagerAppRowSchema),
  channelNames: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
});

export type SlackManagerAppListAnswer = typeof slackManagerAppListAnswerSchema.Type;
