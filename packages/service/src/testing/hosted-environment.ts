import type { HostedEnvironmentValues } from "../environment.js";

export const noHostedEnvironment: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleOpenAiApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  dictationOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  deployment: undefined,
  deploymentOrigin: undefined,
  onPreview: false,
  minimumIosVersion: undefined,
};
