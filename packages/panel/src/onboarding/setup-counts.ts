import { keyStanding, planStanding } from "@repo/features/agent-credentials-model";
import {
  PRODUCT_SETUP_AUDIENCE,
  PRODUCT_SETUP_OUTCOME,
  PRODUCT_SETUP_STEP,
  PRODUCT_SETUP_WAY,
  PRODUCT_SURFACE_EVENT,
  type ProductSetupAudience,
  type ProductSetupOutcome,
  type ProductSetupStep,
  type ProductSetupWay,
} from "@repo/features/analytics";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import {
  PROVIDER_KEY_KIND,
  type ProviderKeyKind,
  type ProviderKeysAnswer,
} from "@repo/features/provider-key-wire";
import { SETUP_AUDIENCE, SETUP_STEP, type SetupAudience, type SetupStep } from "@repo/settings";
import { useEffect, useRef } from "react";
import { appPlatform } from "../app-platform.js";
import type { GitHubReached } from "./setup-github.js";

const STEP_COUNTED = {
  [SETUP_STEP.WELCOME]: PRODUCT_SETUP_STEP.WELCOME,
  [SETUP_STEP.SURVEY]: PRODUCT_SETUP_STEP.SURVEY,
  [SETUP_STEP.JOINING]: PRODUCT_SETUP_STEP.JOINING,
  [SETUP_STEP.TEAM]: PRODUCT_SETUP_STEP.TEAM,
  [SETUP_STEP.AGENT]: PRODUCT_SETUP_STEP.AGENT,
  [SETUP_STEP.GITHUB]: PRODUCT_SETUP_STEP.GITHUB,
  [SETUP_STEP.MAC]: PRODUCT_SETUP_STEP.MAC,
} as const satisfies Record<SetupStep, ProductSetupStep>;

const AUDIENCE_COUNTED = {
  [SETUP_AUDIENCE.ME]: PRODUCT_SETUP_AUDIENCE.ME,
  [SETUP_AUDIENCE.TEAM]: PRODUCT_SETUP_AUDIENCE.TEAM,
  [SETUP_AUDIENCE.INVITED]: PRODUCT_SETUP_AUDIENCE.INVITED,
} as const satisfies Record<SetupAudience, ProductSetupAudience>;

const KIND_WAY = {
  [PROVIDER_KEY_KIND.API_KEY]: PRODUCT_SETUP_WAY.API_KEY,
  [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN]: PRODUCT_SETUP_WAY.CLAUDE_PLAN,
  [PROVIDER_KEY_KIND.CHATGPT_OAUTH]: PRODUCT_SETUP_WAY.CHATGPT_PLAN,
  [PROVIDER_KEY_KIND.GEMINI_PLAN]: PRODUCT_SETUP_WAY.GEMINI_PLAN,
} as const satisfies Record<ProviderKeyKind, ProductSetupWay>;

const ACCESS_WAY = {
  [GITHUB_ACCESS.APP]: PRODUCT_SETUP_WAY.GITHUB_APP,
  [GITHUB_ACCESS.TOKEN]: PRODUCT_SETUP_WAY.GITHUB_TOKEN,
} as const satisfies Record<GitHubAccess, ProductSetupWay>;

interface CountedStep {
  readonly step: SetupStep;
  readonly audience: SetupAudience;
}

interface SetupStepLeft {
  readonly skipped: boolean;
  readonly keys: ProviderKeysAnswer | undefined;
  readonly github: GitHubReached | undefined;
}

interface StandingCredential {
  readonly kind: ProviderKeyKind;
  readonly addedAt: number;
}

function standingCredentials(answer: ProviderKeysAnswer): readonly StandingCredential[] {
  return [
    ...answer.keys
      .filter((key) => keyStanding(key.status))
      .map((key) => ({ kind: PROVIDER_KEY_KIND.API_KEY, addedAt: key.addedAt })),
    ...(answer.subscriptions ?? [])
      .filter(planStanding)
      .map((plan) => ({ kind: plan.kind, addedAt: plan.addedAt })),
  ];
}

function countSetupStep(
  { step, audience }: CountedStep,
  outcome: ProductSetupOutcome,
  way: ProductSetupWay | undefined,
): void {
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.SETUP_STEP, {
    setup_step: STEP_COUNTED[step],
    setup_outcome: outcome,
    setup_audience: AUDIENCE_COUNTED[audience],
    ...(way === undefined ? undefined : { setup_way: way }),
  });
}

function setupAgentWay(answer: ProviderKeysAnswer | undefined): ProductSetupWay | undefined {
  if (answer === undefined) return undefined;

  const newest = standingCredentials(answer).reduce<StandingCredential | undefined>(
    (held, one) => (held === undefined || one.addedAt > held.addedAt ? one : held),
    undefined,
  );

  return newest === undefined ? undefined : KIND_WAY[newest.kind];
}

function leftWay(step: SetupStep, left: SetupStepLeft): ProductSetupWay | undefined {
  if (left.skipped) return undefined;

  if (step === SETUP_STEP.AGENT) return setupAgentWay(left.keys);

  const access = left.github?.access;

  return step === SETUP_STEP.GITHUB && access !== undefined ? ACCESS_WAY[access] : undefined;
}

export function countSetupStepLeft(counted: CountedStep, left: SetupStepLeft): void {
  const way = leftWay(counted.step, left);
  const github = counted.step === SETUP_STEP.GITHUB && !left.skipped && way === undefined;

  if (github && left.github?.known !== true) return;

  const outcome =
    left.skipped || github ? PRODUCT_SETUP_OUTCOME.SKIPPED : PRODUCT_SETUP_OUTCOME.DONE;

  countSetupStep(counted, outcome, way);
}

export function countSetupStepErrored(counted: CountedStep): void {
  countSetupStep(counted, PRODUCT_SETUP_OUTCOME.ERRORED, undefined);
}

export function useSetupStepShown(step: SetupStep, audience: SetupAudience): void {
  const shown = useRef<CountedStep | undefined>(undefined);

  useEffect(() => {
    const held = shown.current;

    if (held?.step === step && held.audience === audience) return;
    shown.current = { step, audience };
    countSetupStep({ step, audience }, PRODUCT_SETUP_OUTCOME.SHOWN, undefined);
  }, [step, audience]);
}
