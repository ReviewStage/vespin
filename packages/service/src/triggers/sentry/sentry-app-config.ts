import { Config, Context, Data, Effect, Layer, Option, Redacted } from "effect";
import { text } from "../../core.js";
import { allowedWorkspacesOf, type TriggerAppService, triggerAppService } from "../trigger-app.js";

const SENTRY_APP_ENVIRONMENT = {
  SLUG: "SENTRY_APP_SLUG",
  CLIENT_ID: "SENTRY_APP_CLIENT_ID",
  CLIENT_SECRET: "SENTRY_APP_CLIENT_SECRET",
  ALLOWED_WORKSPACES: "SENTRY_APP_ALLOWED_WORKSPACES",
} as const;

export interface SentryAppSettings {
  readonly slug: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
}

class SentryAppNotConfigured extends Data.TaggedError("SentryAppNotConfigured")<{
  readonly missing: readonly string[];
}> {
  override get message(): string {
    return `The Sentry integration is not configured on this deployment: ${this.missing.join(", ")}`;
  }
}

export type SentryAppService = TriggerAppService<SentryAppSettings, SentryAppNotConfigured>;

export class SentryApp extends Context.Service<SentryApp, SentryAppService>()("SentryApp") {}

export function sentryAppService(
  settings: SentryAppSettings | undefined,
  missing: readonly string[],
  allowedWorkspaces?: ReadonlySet<string>,
): SentryAppService {
  return triggerAppService(settings, allowedWorkspaces, {
    unset: new SentryAppNotConfigured({ missing }),
    notAllowed: new SentryAppNotConfigured({
      missing: [SENTRY_APP_ENVIRONMENT.ALLOWED_WORKSPACES],
    }),
  });
}

export const sentryAppFromEnvironment: Layer.Layer<SentryApp, Config.ConfigError> = Layer.effect(
  SentryApp,
  Effect.map(
    Config.all({
      slug: Config.option(Config.String(SENTRY_APP_ENVIRONMENT.SLUG)),
      clientId: Config.option(Config.String(SENTRY_APP_ENVIRONMENT.CLIENT_ID)),
      clientSecret: Config.option(Config.Redacted(SENTRY_APP_ENVIRONMENT.CLIENT_SECRET)),
      allowedWorkspaces: Config.option(Config.String(SENTRY_APP_ENVIRONMENT.ALLOWED_WORKSPACES)),
    }),
    (read) => {
      const slug = text(Option.getOrUndefined(read.slug));
      const clientId = text(Option.getOrUndefined(read.clientId));

      const clientSecret = text(
        Option.getOrUndefined(Option.map(read.clientSecret, Redacted.value)),
      );

      const missing = [
        [SENTRY_APP_ENVIRONMENT.SLUG, slug],
        [SENTRY_APP_ENVIRONMENT.CLIENT_ID, clientId],
        [SENTRY_APP_ENVIRONMENT.CLIENT_SECRET, clientSecret],
      ].flatMap(([name, value]) => (value === undefined ? [String(name)] : []));

      return sentryAppService(
        slug !== undefined && clientId !== undefined && clientSecret !== undefined
          ? { slug, clientId, clientSecret: Redacted.make(clientSecret) }
          : undefined,
        missing,
        allowedWorkspacesOf(Option.getOrUndefined(read.allowedWorkspaces)),
      );
    },
  ),
);
