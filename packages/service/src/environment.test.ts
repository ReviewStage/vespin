import assert from "node:assert/strict";
import {
  KEY_RING_FAULT,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
} from "@repo/database/models/provider-key-seal";
import { ConfigProvider, Effect, Layer, Logger, Redacted } from "effect";
import { test } from "vitest";
import {
  HostedEnvironment,
  type HostedEnvironmentValues,
  hostedEnvironment,
} from "./environment.js";
import { CRON_ENVIRONMENT } from "./maintenance/maintenance-bounds.js";

async function environmentOver(
  variables: Record<string, string | undefined>,
  logged: string[] = [],
): Promise<HostedEnvironmentValues> {
  const previous = new Map(Object.keys(variables).map((name) => [name, process.env[name]]));

  for (const [name, value] of Object.entries(variables)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  const recorder = Logger.make(({ message }) => {
    logged.push(JSON.stringify(message));
  });

  try {
    return await Effect.runPromise(
      Effect.provide(HostedEnvironment, hostedEnvironment).pipe(
        Effect.provide(Layer.succeed(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv())),
        Effect.provide(Logger.layer([recorder])),
      ),
    );
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test("a blank secret, empty or spaces alone, reads as unset", async () => {
  for (const blank of ["", "   ", "\n\t "]) {
    const environment = await environmentOver({ [CRON_ENVIRONMENT.CRON_SECRET]: blank });
    assert.equal(environment.cronSecret, undefined, JSON.stringify(blank));
  }
});

test("a malformed or duplicated key ring is logged by its fault, never its value, and an unset or readable one is not", async () => {
  const key = Buffer.alloc(32, 7).toString("base64");

  for (const [ring, fault] of [
    [undefined, undefined],
    [`1:${key}`, undefined],
    ["1:not-a-32-byte-key", KEY_RING_FAULT.MALFORMED],
    [`1:${key},1:${key}`, KEY_RING_FAULT.DUPLICATE],
  ] as const) {
    const logged: string[] = [];
    await environmentOver({ [PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS]: ring }, logged);

    assert.deepEqual(
      logged,
      fault === undefined
        ? []
        : [
            JSON.stringify([
              `${PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS} cannot be read: ${fault}`,
            ]),
          ],
    );
  }
});

test("an iOS floor that is not a version is logged and refuses no build, and a blank one is unset", async () => {
  for (const [set, floor, faults] of [
    [undefined, undefined, 0],
    [" ", undefined, 0],
    [" 0.1.18 ", "0.1.18", 0],
    ["v0.1.18", undefined, 1],
    ["112", undefined, 1],
  ] as const) {
    const logged: string[] = [];
    const environment = await environmentOver({ MIN_IOS_VERSION: set }, logged);
    assert.deepEqual([environment.minimumIosVersion, logged.length], [floor, faults], String(set));
  }
});

test("titles and dictation read their own OpenAI key, else the suggestions and the voice key, and a blank one falls back too", async () => {
  const shared = { SUGGESTIONS_OPENAI_API_KEY: "suggestions", VOICE_OPENAI_API_KEY: "voice" };
  const own = { TITLE_OPENAI_API_KEY: "title", DICTATION_OPENAI_API_KEY: "dictation" };
  const blank = { TITLE_OPENAI_API_KEY: " ", DICTATION_OPENAI_API_KEY: "" };
  const unset = { SUGGESTIONS_OPENAI_API_KEY: undefined, VOICE_OPENAI_API_KEY: undefined };

  for (const [variables, title, dictation] of [
    [{ ...shared, ...own }, "title", "dictation"],
    [{ ...shared, ...blank }, "suggestions", "voice"],
    [{ ...unset, ...own }, "title", "dictation"],
    [{ ...unset, ...blank }, undefined, undefined],
  ] as const) {
    const environment = await environmentOver(variables);

    const read = [
      environment.titleOpenAiApiKey,
      environment.dictationOpenAiApiKey,
      environment.suggestionsOpenAiApiKey,
      environment.voiceOpenAiApiKey,
    ].map((key) => (key === undefined ? undefined : Redacted.value(key)));

    assert.deepEqual(read, [
      title,
      dictation,
      variables.SUGGESTIONS_OPENAI_API_KEY,
      variables.VOICE_OPENAI_API_KEY,
    ]);
  }
});

test("a Preview's stand-in API keys are read on a Preview alone, and production and a local run read none and stand off Preview, set or not", async () => {
  const standIns = {
    PREVIEW_ANTHROPIC_API_KEY: "sk-ant-preview-stand-in-1111",
    PREVIEW_OPENAI_API_KEY: "sk-proj-preview-stand-in-1111",
  };

  const preview = await environmentOver({ ...standIns, VERCEL_ENV: "preview" });
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(preview.previewApiKeys).map(([provider, key]) => [
        provider,
        Redacted.value(key),
      ]),
    ),
    { anthropic: standIns.PREVIEW_ANTHROPIC_API_KEY, openai: standIns.PREVIEW_OPENAI_API_KEY },
  );
  assert.equal(preview.onPreview, true);
  assert.equal((await environmentOver({ VERCEL_ENV: "preview" })).onPreview, true);

  for (const deployment of ["production", "development", undefined]) {
    const elsewhere = await environmentOver({ ...standIns, VERCEL_ENV: deployment });
    assert.deepEqual(elsewhere.previewApiKeys, {}, String(deployment));
    assert.equal(elsewhere.onPreview, false, String(deployment));
  }
});

test("the deployment's origin is the named one, else production's own host in production, else the deployment's host", async () => {
  const hosts = {
    APP_DEPLOYMENT_ORIGIN: undefined,
    VERCEL_PROJECT_PRODUCTION_URL: "app.test",
    VERCEL_URL: "build.app.test",
  };

  for (const [variables, origin] of [
    [
      { APP_DEPLOYMENT_ORIGIN: " http://named.test ", VERCEL_ENV: "production" },
      "http://named.test",
    ],
    [{ APP_DEPLOYMENT_ORIGIN: " ", VERCEL_ENV: "production" }, "https://app.test"],
    [{ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "" }, "https://build.app.test"],
    [{ VERCEL_ENV: "preview" }, "https://build.app.test"],
    [{ VERCEL_ENV: undefined, VERCEL_URL: undefined }, undefined],
  ] as const) {
    const environment = await environmentOver({ ...hosts, ...variables });
    assert.equal(environment.deploymentOrigin, origin, JSON.stringify(variables));
  }
});
