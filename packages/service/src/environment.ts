import {
  KEY_RING_FAULT,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import { PROVIDER_KEY_PROVIDER, type ProviderKeyProvider } from "@repo/features/provider-key-wire";
import { Config, ConfigProvider, Context, Effect, Layer, Option, Redacted, Result } from "effect";
import {
  AUTH_DEPLOYMENT_ENVIRONMENT,
  DEPLOYMENT_ENVIRONMENT,
  GITHUB_APP_ENVIRONMENT,
} from "./auth/auth-deployment.js";
import { text } from "./core.js";
import { CRON_ENVIRONMENT } from "./maintenance/maintenance-bounds.js";
import { POSTHOG_ENVIRONMENT } from "./providers/posthog.js";

const DEPLOYMENT_ORIGIN_ENVIRONMENT = {
  NAMED: "APP_DEPLOYMENT_ORIGIN",
  PRODUCTION_HOST: "VERCEL_PROJECT_PRODUCTION_URL",
} as const;

const TITLE_MODEL_ENVIRONMENT = {
  ANTHROPIC_API_KEY: "TITLE_ANTHROPIC_API_KEY",
} as const;

const VOICE_ENVIRONMENT = {
  OPENAI_API_KEY: "VOICE_OPENAI_API_KEY",
} as const;

const SUGGESTIONS_ENVIRONMENT = {
  OPENAI_API_KEY: "SUGGESTIONS_OPENAI_API_KEY",
} as const;

export const PREVIEW_API_KEY_ENVIRONMENT = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "PREVIEW_ANTHROPIC_API_KEY",
  [PROVIDER_KEY_PROVIDER.OPENAI]: "PREVIEW_OPENAI_API_KEY",
  [PROVIDER_KEY_PROVIDER.CURSOR]: "PREVIEW_CURSOR_API_KEY",
  [PROVIDER_KEY_PROVIDER.GOOGLE]: "PREVIEW_GOOGLE_API_KEY",
  [PROVIDER_KEY_PROVIDER.XAI]: "PREVIEW_XAI_API_KEY",
} as const satisfies Record<ProviderKeyProvider, string>;

export type PreviewApiKeys = Readonly<Partial<Record<ProviderKeyProvider, Redacted.Redacted>>>;

export interface HostedEnvironmentValues {
  readonly posthogPersonalApiKey: Redacted.Redacted | undefined;
  readonly posthogProjectId: string | undefined;
  readonly posthogApiHost: string | undefined;
  readonly posthogProjectApiKey: Redacted.Redacted | undefined;
  readonly posthogIngestHost: string | undefined;
  readonly cronSecret: Redacted.Redacted | undefined;
  readonly githubWebhookSecret: Redacted.Redacted | undefined;
  readonly providerKeyEncryptionKeys: Redacted.Redacted | undefined;
  readonly titleAnthropicApiKey: Redacted.Redacted | undefined;
  readonly voiceOpenAiApiKey: Redacted.Redacted | undefined;
  readonly suggestionsOpenAiApiKey: Redacted.Redacted | undefined;
  readonly previewApiKeys: PreviewApiKeys;
  readonly deployment: string | undefined;
  readonly deploymentOrigin: string | undefined;
  readonly onPreview: boolean;
}

export class HostedEnvironment extends Context.Service<
  HostedEnvironment,
  HostedEnvironmentValues
>()("HostedEnvironment") {}

export function present(value: Option.Option<string>): string | undefined {
  return text(Option.getOrUndefined(value));
}

export function presentSecret(
  value: Option.Option<Redacted.Redacted>,
): Redacted.Redacted | undefined {
  return Option.getOrUndefined(
    Option.flatMap(value, (secret) =>
      Option.map(Option.fromNullishOr(text(Redacted.value(secret))), Redacted.make),
    ),
  );
}

function previewApiKeysOf(
  environment: string | undefined,
  read: Record<ProviderKeyProvider, Option.Option<Redacted.Redacted>>,
): PreviewApiKeys {
  if (environment !== DEPLOYMENT_ENVIRONMENT.PREVIEW) return {};
  const keys: Partial<Record<ProviderKeyProvider, Redacted.Redacted>> = {};

  for (const provider of Object.values(PROVIDER_KEY_PROVIDER)) {
    const key = presentSecret(read[provider]);

    if (key !== undefined) keys[provider] = key;
  }

  return keys;
}

interface DeploymentOriginVariables {
  readonly deployment: string | undefined;
  readonly named: string | undefined;
  readonly productionHost: string | undefined;
  readonly deploymentHost: string | undefined;
}

function deploymentOriginOf(read: DeploymentOriginVariables): string | undefined {
  if (read.named !== undefined) return read.named;

  const production =
    read.deployment === DEPLOYMENT_ENVIRONMENT.PRODUCTION ? read.productionHost : undefined;

  const host = production ?? read.deploymentHost;

  return host === undefined ? undefined : `https://${host}`;
}

const logUnreadableKeyRing = Effect.fnUntraced(function* (keys: Redacted.Redacted | undefined) {
  const ring = parseKeyRing(keys);

  if (Result.isFailure(ring) && ring.failure !== KEY_RING_FAULT.EMPTY) {
    yield* Effect.logError(
      `${PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS} cannot be read: ${ring.failure}`,
    );
  }
});

export const hostedEnvironment = Layer.effect(
  HostedEnvironment,
  Effect.flatMap(
    Config.all({
      posthogPersonalApiKey: Config.option(Config.Redacted(POSTHOG_ENVIRONMENT.PERSONAL_API_KEY)),
      posthogProjectId: Config.option(Config.String(POSTHOG_ENVIRONMENT.PROJECT_ID)),
      posthogApiHost: Config.option(Config.String(POSTHOG_ENVIRONMENT.API_HOST)),
      posthogProjectApiKey: Config.option(Config.Redacted(POSTHOG_ENVIRONMENT.PROJECT_API_KEY)),
      posthogIngestHost: Config.option(Config.String(POSTHOG_ENVIRONMENT.HOST)),
      cronSecret: Config.option(Config.Redacted(CRON_ENVIRONMENT.CRON_SECRET)),
      githubWebhookSecret: Config.option(Config.Redacted(GITHUB_APP_ENVIRONMENT.WEBHOOK_SECRET)),
      providerKeyEncryptionKeys: Config.option(
        Config.Redacted(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS),
      ),
      titleAnthropicApiKey: Config.option(
        Config.Redacted(TITLE_MODEL_ENVIRONMENT.ANTHROPIC_API_KEY),
      ),
      voiceOpenAiApiKey: Config.option(Config.Redacted(VOICE_ENVIRONMENT.OPENAI_API_KEY)),
      suggestionsOpenAiApiKey: Config.option(
        Config.Redacted(SUGGESTIONS_ENVIRONMENT.OPENAI_API_KEY),
      ),
      deployment: Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
      namedOrigin: Config.option(Config.String(DEPLOYMENT_ORIGIN_ENVIRONMENT.NAMED)),
      productionHost: Config.option(Config.String(DEPLOYMENT_ORIGIN_ENVIRONMENT.PRODUCTION_HOST)),
      deploymentHost: Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST)),
      previewApiKeys: Config.all({
        [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Config.option(
          Config.Redacted(PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.ANTHROPIC]),
        ),
        [PROVIDER_KEY_PROVIDER.OPENAI]: Config.option(
          Config.Redacted(PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.OPENAI]),
        ),
        [PROVIDER_KEY_PROVIDER.CURSOR]: Config.option(
          Config.Redacted(PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.CURSOR]),
        ),
        [PROVIDER_KEY_PROVIDER.GOOGLE]: Config.option(
          Config.Redacted(PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.GOOGLE]),
        ),
        [PROVIDER_KEY_PROVIDER.XAI]: Config.option(
          Config.Redacted(PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.XAI]),
        ),
      }),
    }),
    (read) => {
      const cronSecret = presentSecret(read.cronSecret);
      const deployment = present(read.deployment);

      const values: HostedEnvironmentValues = {
        posthogPersonalApiKey: presentSecret(read.posthogPersonalApiKey),
        posthogProjectId: present(read.posthogProjectId),
        posthogApiHost: present(read.posthogApiHost),
        posthogProjectApiKey: presentSecret(read.posthogProjectApiKey),
        posthogIngestHost: present(read.posthogIngestHost),
        cronSecret,
        githubWebhookSecret: presentSecret(read.githubWebhookSecret),
        providerKeyEncryptionKeys: presentSecret(read.providerKeyEncryptionKeys),
        titleAnthropicApiKey: presentSecret(read.titleAnthropicApiKey),
        voiceOpenAiApiKey: presentSecret(read.voiceOpenAiApiKey),
        suggestionsOpenAiApiKey: presentSecret(read.suggestionsOpenAiApiKey),
        previewApiKeys: previewApiKeysOf(deployment, read.previewApiKeys),
        deployment,
        deploymentOrigin: deploymentOriginOf({
          deployment,
          named: present(read.namedOrigin),
          productionHost: present(read.productionHost),
          deploymentHost: present(read.deploymentHost),
        }),
        onPreview: deployment === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      };

      return Effect.as(logUnreadableKeyRing(values.providerKeyEncryptionKeys), values);
    },
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);
