import { Config, Context, Data, Effect, Layer, Option, type Redacted } from "effect";
import { text } from "../core.js";
import { presentSecret } from "../environment.js";

const SLACK_APP_ENVIRONMENT = {
  CLIENT_ID: "SLACK_APP_CLIENT_ID",
  CLIENT_SECRET: "SLACK_APP_CLIENT_SECRET",
  SIGNING_SECRET: "SLACK_APP_SIGNING_SECRET",
} as const;

export const SLACK_BOT_SCOPES = [
  "app_mentions:read",
  "assistant:write",
  "channels:history",
  "channels:join",
  "channels:manage",
  "channels:read",
  "chat:write",
  "chat:write.customize",
  "chat:write.public",
  "files:read",
  "files:write",
  "groups:history",
  "groups:read",
  "groups:write",
  "im:history",
  "im:read",
  "im:write",
  "reactions:read",
  "reactions:write",
  "team:read",
  "usergroups:read",
  "users.profile:read",
  "users:read",
  "users:read.email",
] as const;

export const SLACK_MEMBER_SCOPES = [
  "chat:write",
  "reactions:write",
  "files:write",
  "files:read",
] as const;

export interface SlackAppSettings {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly signingSecret: Redacted.Redacted<string>;
}

class SlackAppNotConfigured extends Data.TaggedError("SlackAppNotConfigured")<{
  readonly missing: readonly string[];
}> {
  override get message(): string {
    return `The Slack app is not configured on this deployment: ${this.missing.join(", ")}`;
  }
}

export interface SlackAppService {
  readonly settings: Effect.Effect<SlackAppSettings, SlackAppNotConfigured>;
}

export class SlackApp extends Context.Service<SlackApp, SlackAppService>()("SlackApp") {}

export function slackAppService(
  settings: SlackAppSettings | undefined,
  missing: readonly string[],
): SlackAppService {
  return {
    settings:
      settings === undefined
        ? Effect.fail(new SlackAppNotConfigured({ missing }))
        : Effect.succeed(settings),
  };
}

export const slackAppFromEnvironment: Layer.Layer<SlackApp, Config.ConfigError> = Layer.effect(
  SlackApp,
  Effect.map(
    Config.all({
      clientId: Config.option(Config.String(SLACK_APP_ENVIRONMENT.CLIENT_ID)),
      clientSecret: Config.option(Config.Redacted(SLACK_APP_ENVIRONMENT.CLIENT_SECRET)),
      signingSecret: Config.option(Config.Redacted(SLACK_APP_ENVIRONMENT.SIGNING_SECRET)),
    }),
    (read) => {
      const clientId = text(Option.getOrUndefined(read.clientId));
      const clientSecret = presentSecret(read.clientSecret);
      const signingSecret = presentSecret(read.signingSecret);

      const missing = [
        [SLACK_APP_ENVIRONMENT.CLIENT_ID, clientId],
        [SLACK_APP_ENVIRONMENT.CLIENT_SECRET, clientSecret],
        [SLACK_APP_ENVIRONMENT.SIGNING_SECRET, signingSecret],
      ].flatMap(([name, value]) => (value === undefined ? [String(name)] : []));

      return slackAppService(
        clientId !== undefined && clientSecret !== undefined && signingSecret !== undefined
          ? {
              clientId,
              clientSecret,
              signingSecret,
            }
          : undefined,
        missing,
      );
    },
  ),
);
