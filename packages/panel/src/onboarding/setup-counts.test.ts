import assert from "node:assert/strict";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeysAnswer,
} from "@repo/features/provider-key-wire";
import { SETUP_AUDIENCE, SETUP_STEP } from "@repo/settings";
import { afterAll, afterEach, test } from "vitest";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { countSetupStepLeft } from "./setup-counts.js";

const AT = Date.UTC(2026, 11, 9, 12);

const counted: { readonly name: string; readonly properties: unknown }[] = [];

const uninstall = fakeAppPlatform({
  recordSurfaceEvent: (name, properties) => counted.push({ name, properties }),
});

afterEach(() => {
  counted.length = 0;
});

afterAll(uninstall);

const KEYS: ProviderKeysAnswer = {
  keys: [
    {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      hint: "…abcd",
      status: PROVIDER_KEY_STATUS.VERIFIED,
      addedAt: AT,
      statusAt: AT,
    },
  ],
  subscriptions: [
    {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      hint: "Claude",
      status: PROVIDER_KEY_STATUS.VERIFIED,
      addedAt: AT + 60_000,
      statusAt: AT,
      id: "claude-plan",
      position: 0,
    },
    {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      hint: "ChatGPT",
      status: PROVIDER_KEY_STATUS.INVALID,
      addedAt: AT + 120_000,
      statusAt: AT,
      id: "chatgpt-plan",
      position: 1,
    },
  ],
};

test("leaving the agent step counts the newest credential that still stands as its way", () => {
  countSetupStepLeft(
    { step: SETUP_STEP.AGENT, audience: SETUP_AUDIENCE.ME },
    { skipped: false, keys: KEYS, github: undefined },
  );

  assert.deepEqual(counted, [
    {
      name: "setup:step",
      properties: {
        setup_step: "agent",
        setup_outcome: "done",
        setup_audience: "me",
        setup_way: "claude_plan",
      },
    },
  ]);
});

test("finishing on GitHub counts it skipped once read with no repository, how once reached, and nothing while unread", () => {
  const github = { step: SETUP_STEP.GITHUB, audience: SETUP_AUDIENCE.TEAM };
  const left = { skipped: false, keys: undefined };
  countSetupStepLeft(github, { ...left, github: undefined });
  countSetupStepLeft(github, { ...left, github: { access: undefined, known: false } });
  countSetupStepLeft(github, { ...left, github: { access: undefined, known: true } });
  countSetupStepLeft(github, { ...left, github: { access: GITHUB_ACCESS.TOKEN, known: true } });

  assert.deepEqual(counted, [
    {
      name: "setup:step",
      properties: { setup_step: "github", setup_outcome: "skipped", setup_audience: "team" },
    },
    {
      name: "setup:step",
      properties: {
        setup_step: "github",
        setup_outcome: "done",
        setup_audience: "team",
        setup_way: "github_token",
      },
    },
  ]);
});
