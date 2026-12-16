import { Config, Context, Data, Effect, Layer, Option, Redacted } from "effect";
import { text } from "../../core.js";

const LINEAR_APP_ENVIRONMENT = {
  CLIENT_ID: "LINEAR_APP_CLIENT_ID",
  CLIENT_SECRET: "LINEAR_APP_CLIENT_SECRET",
  WEBHOOK_SECRET: "LINEAR_APP_WEBHOOK_SECRET",
  ALLOWED_WORKSPACES: "LINEAR_APP_ALLOWED_WORKSPACES",
} as const;

export interface LinearAppSettings {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly webhookSecret: Redacted.Redacted<string>;
}

class LinearAppNotConfigured extends Data.TaggedError("LinearAppNotConfigured")<{
  readonly missing: readonly string[];
}> {
  override get message(): string {
    return `The Linear app is not configured on this deployment: ${this.missing.join(", ")}`;
  }
}

export interface LinearAppService {
  readonly settings: Effect.Effect<LinearAppSettings, LinearAppNotConfigured>;
  readonly workspaceSettings: (
    workspaceId: string,
  ) => Effect.Effect<LinearAppSettings, LinearAppNotConfigured>;
}

export class LinearApp extends Context.Service<LinearApp, LinearAppService>()("LinearApp") {}

export function linearAppService(
  settings: LinearAppSettings | undefined,
  missing: readonly string[],
  allowedWorkspaces?: ReadonlySet<string>,
): LinearAppService {
  const read =
    settings === undefined
      ? Effect.fail(new LinearAppNotConfigured({ missing }))
      : Effect.succeed(settings);

  return {
    settings: read,
    workspaceSettings: (workspaceId) =>
      allowedWorkspaces === undefined || allowedWorkspaces.has(workspaceId)
        ? read
        : Effect.fail(
            new LinearAppNotConfigured({ missing: [LINEAR_APP_ENVIRONMENT.ALLOWED_WORKSPACES] }),
          ),
  };
}

function allowedWorkspacesOf(listed: string | undefined): ReadonlySet<string> | undefined {
  const ids = (listed ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);

  return ids.length === 0 ? undefined : new Set(ids);
}

function secretOf(value: Option.Option<Redacted.Redacted<string>>): string | undefined {
  return text(Option.getOrUndefined(Option.map(value, Redacted.value)));
}

export const linearAppFromEnvironment: Layer.Layer<LinearApp, Config.ConfigError> = Layer.effect(
  LinearApp,
  Effect.map(
    Config.all({
      clientId: Config.option(Config.String(LINEAR_APP_ENVIRONMENT.CLIENT_ID)),
      clientSecret: Config.option(Config.Redacted(LINEAR_APP_ENVIRONMENT.CLIENT_SECRET)),
      webhookSecret: Config.option(Config.Redacted(LINEAR_APP_ENVIRONMENT.WEBHOOK_SECRET)),
      allowedWorkspaces: Config.option(Config.String(LINEAR_APP_ENVIRONMENT.ALLOWED_WORKSPACES)),
    }),
    (read) => {
      const clientId = text(Option.getOrUndefined(read.clientId));
      const clientSecret = secretOf(read.clientSecret);
      const webhookSecret = secretOf(read.webhookSecret);

      const missing = [
        [LINEAR_APP_ENVIRONMENT.CLIENT_ID, clientId],
        [LINEAR_APP_ENVIRONMENT.CLIENT_SECRET, clientSecret],
        [LINEAR_APP_ENVIRONMENT.WEBHOOK_SECRET, webhookSecret],
      ].flatMap(([name, value]) => (value === undefined ? [String(name)] : []));

      return linearAppService(
        clientId !== undefined && clientSecret !== undefined && webhookSecret !== undefined
          ? {
              clientId,
              clientSecret: Redacted.make(clientSecret),
              webhookSecret: Redacted.make(webhookSecret),
            }
          : undefined,
        missing,
        allowedWorkspacesOf(Option.getOrUndefined(read.allowedWorkspaces)),
      );
    },
  ),
);
