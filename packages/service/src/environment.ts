import {
  KEY_RING_FAULT,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import { readHostVersion } from "@repo/features/host-wire";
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
  OPENAI_API_KEY: "TITLE_OPENAI_API_KEY",
} as const;

const VOICE_ENVIRONMENT = {
  OPENAI_API_KEY: "VOICE_OPENAI_API_KEY",
} as const;

const DICTATION_ENVIRONMENT = {
  OPENAI_API_KEY: "DICTATION_OPENAI_API_KEY",
} as const;

const SUGGESTIONS_ENVIRONMENT = {
  OPENAI_API_KEY: "SUGGESTIONS_OPENAI_API_KEY",
} as const;

const CLIENT_FLOOR_ENVIRONMENT = {
  MIN_IOS_VERSION: "MIN_IOS_VERSION",
} as const;

export const PREVIEW_API_KEY_ENVIRONMENT = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "PREVIEW_ANTHROPIC_API_KEY",
  [PROVIDER_KEY_PROVIDER.OPENAI]: "PREVIEW_OPENAI_API_KEY",
  [PROVIDER_KEY_PROVIDER.CURSOR]: "PREVIEW_CURSOR_API_KEY",
  [PROVIDER_KEY_PROVIDER.GOOGLE]: "PREVIEW_GOOGLE_API_KEY",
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
  readonly titleOpenAiApiKey: Redacted.Redacted | undefined;
  readonly voiceOpenAiApiKey: Redacted.Redacted | undefined;
  readonly dictationOpenAiApiKey: Redacted.Redacted | undefined;
  readonly suggestionsOpenAiApiKey: Redacted.Redacted | undefined;
  readonly previewApiKeys: PreviewApiKeys;
  readonly deployment: string | undefined;
  readonly deploymentOrigin: string | undefined;
  readonly onPreview: boolean;
  readonly minimumIosVersion: string | undefined;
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
  read: Record<ProviderKeyProvider, Redacted.Redacted | undefined>,
): PreviewApiKeys {
  if (environment !== DEPLOYMENT_ENVIRONMENT.PREVIEW) return {};
  const keys: Partial<Record<ProviderKeyProvider, Redacted.Redacted>> = {};

  for (const provider of Object.values(PROVIDER_KEY_PROVIDER)) {
    const key = read[provider];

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

const readableIosFloor = Effect.fnUntraced(function* (floor: string | undefined) {
  if (floor === undefined || readHostVersion(floor) !== undefined) return floor;

  yield* Effect.logError(
    `${CLIENT_FLOOR_ENVIRONMENT.MIN_IOS_VERSION} is not a version such as 0.1.18, so no iOS build is refused by it`,
  );

  return undefined;
});

export const secret = (name: string) =>
  Config.map(Config.option(Config.Redacted(name)), presentSecret);

const secretOr = (name: string, fallback: string) =>
  Config.map(
    Config.all({ own: secret(name), shared: secret(fallback) }),
    ({ own, shared }) => own ?? shared,
  );

export const plain = (name: string) => Config.map(Config.option(Config.String(name)), present);

export const hostedEnvironment = Layer.effect(
  HostedEnvironment,
  Effect.flatMap(
    Config.all({
      values: Config.all({
        posthogPersonalApiKey: secret(POSTHOG_ENVIRONMENT.PERSONAL_API_KEY),
        posthogProjectId: plain(POSTHOG_ENVIRONMENT.PROJECT_ID),
        posthogApiHost: plain(POSTHOG_ENVIRONMENT.API_HOST),
        posthogProjectApiKey: secret(POSTHOG_ENVIRONMENT.PROJECT_API_KEY),
        posthogIngestHost: plain(POSTHOG_ENVIRONMENT.HOST),
        cronSecret: secret(CRON_ENVIRONMENT.CRON_SECRET),
        githubWebhookSecret: secret(GITHUB_APP_ENVIRONMENT.WEBHOOK_SECRET),
        providerKeyEncryptionKeys: secret(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS),
        titleOpenAiApiKey: secretOr(
          TITLE_MODEL_ENVIRONMENT.OPENAI_API_KEY,
          SUGGESTIONS_ENVIRONMENT.OPENAI_API_KEY,
        ),
        voiceOpenAiApiKey: secret(VOICE_ENVIRONMENT.OPENAI_API_KEY),
        dictationOpenAiApiKey: secretOr(
          DICTATION_ENVIRONMENT.OPENAI_API_KEY,
          VOICE_ENVIRONMENT.OPENAI_API_KEY,
        ),
        suggestionsOpenAiApiKey: secret(SUGGESTIONS_ENVIRONMENT.OPENAI_API_KEY),
        deployment: plain(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT),
      }),
      iosFloor: plain(CLIENT_FLOOR_ENVIRONMENT.MIN_IOS_VERSION),
      origin: Config.all({
        named: plain(DEPLOYMENT_ORIGIN_ENVIRONMENT.NAMED),
        productionHost: plain(DEPLOYMENT_ORIGIN_ENVIRONMENT.PRODUCTION_HOST),
        deploymentHost: plain(AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST),
      }),
      previewApiKeys: Config.all({
        [PROVIDER_KEY_PROVIDER.ANTHROPIC]: secret(
          PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.ANTHROPIC],
        ),
        [PROVIDER_KEY_PROVIDER.OPENAI]: secret(
          PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.OPENAI],
        ),
        [PROVIDER_KEY_PROVIDER.CURSOR]: secret(
          PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.CURSOR],
        ),
        [PROVIDER_KEY_PROVIDER.GOOGLE]: secret(
          PREVIEW_API_KEY_ENVIRONMENT[PROVIDER_KEY_PROVIDER.GOOGLE],
        ),
      }),
    }),
    Effect.fnUntraced(function* ({ values, iosFloor, origin, previewApiKeys }) {
      const { deployment } = values;
      yield* logUnreadableKeyRing(values.providerKeyEncryptionKeys);

      return {
        ...values,
        previewApiKeys: previewApiKeysOf(deployment, previewApiKeys),
        deploymentOrigin: deploymentOriginOf({ deployment, ...origin }),
        onPreview: deployment === DEPLOYMENT_ENVIRONMENT.PREVIEW,
        minimumIosVersion: yield* readableIosFloor(iosFloor),
      };
    }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);
