import {
  CREDENTIAL_WORDS,
  type Credential,
  type CredentialProvider,
  credentialsOf,
  HARNESSES_DRAWN,
  keysOf,
  plansOf,
} from "./agent-credentials-model.js";
import { AGENT_PAYER, type AgentPayer } from "./agent-wire.js";
import { harnessOfProvider, planPayerOfHarness } from "./harness-spec.js";
import { fullestPercent, percentWords } from "./plan-usage-model.js";
import {
  CONNECTED_PROVIDER_KEY_STATUSES,
  PROVIDER_KEY_STATUS,
  type ProviderKeyStatus,
  type ProviderKeysAnswer,
  planRoomResetsAt,
  planStopped,
  type StoppablePlan,
  type SubscriptionKeySummary,
  planStanding as statusAt,
} from "./provider-key-wire.js";
import { dueText, spanText } from "./time-format.js";

const PAYING_STATUSES: readonly ProviderKeyStatus[] = [
  ...CONNECTED_PROVIDER_KEY_STATUSES,
  PROVIDER_KEY_STATUS.QUOTA_EXCEEDED,
];

const ROOM_WORDS = {
  AT_CAP: "At its cap",
  LIMIT: "At limit",
  CAP: "At cap",
  JOINED: " · ",
} as const;

const NEAR_PERCENT = 10;

const FULL_PERCENT = 100;

function rowOf(credential: Credential): StoppablePlan {
  return "plan" in credential ? credential.plan : credential.key;
}

function atLimit(row: StoppablePlan, now: number): boolean {
  const status = statusAt(row, now);

  return (
    status === PROVIDER_KEY_STATUS.LIMIT_REACHED || status === PROVIDER_KEY_STATUS.QUOTA_EXCEEDED
  );
}

function hasRoom(row: StoppablePlan, now: number): boolean {
  return !atLimit(row, now) && !planStopped(row, now);
}

function payingCredentials(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
): readonly Credential[] {
  const own = credentialsOf(plansOf(answer, provider), keysOf(answer, provider));

  const shared = credentialsOf(
    [],
    (answer.workspaceKeys ?? []).filter((key) => key.provider === provider),
  );

  return [...own, ...shared].filter((credential) =>
    PAYING_STATUSES.includes(rowOf(credential).status),
  );
}

function soonestBack(rows: readonly StoppablePlan[], now: number): number | undefined {
  const ends = rows.flatMap((row) => planRoomResetsAt(row, now) ?? []);

  return ends.length === 0 ? undefined : Math.min(...ends);
}

function backWords(words: string, until: number | undefined, now: number): string {
  return until === undefined
    ? words
    : `${words}, ${CREDENTIAL_WORDS.BACK_AT} ${dueText(until, now)}`;
}

export function outOfRoomWords(plan: StoppablePlan, now: number = Date.now()): string | undefined {
  if (hasRoom(plan, now)) return undefined;

  const words =
    atLimit(plan, now) || plan.stopAtPercent === undefined || plan.stopAtPercent === null
      ? CREDENTIAL_WORDS.AT_LIMIT
      : `${CREDENTIAL_WORDS.STOPPED_AT} ${percentWords(plan.stopAtPercent)}`;

  return backWords(words, planRoomResetsAt(plan, now), now);
}

function outRows(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
  now: number,
): readonly StoppablePlan[] {
  const rows = payingCredentials(answer, provider).map(rowOf);

  return rows.some((row) => hasRoom(row, now)) ? [] : rows;
}

export function providerOutOfRoomWords(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
  now: number = Date.now(),
): string | undefined {
  const rows = outRows(answer, provider, now);

  if (rows.length === 0) return undefined;

  return rows.some((row) => atLimit(row, now)) ? CREDENTIAL_WORDS.AT_LIMIT : ROOM_WORDS.AT_CAP;
}

export function keysBeside(
  answer: ProviderKeysAnswer,
  machine: readonly CredentialProvider[],
): ProviderKeysAnswer {
  const besides = ({ provider }: { readonly provider: CredentialProvider }) =>
    !machine.includes(provider);

  return {
    ...answer,
    keys: answer.keys.filter(besides),
    subscriptions: (answer.subscriptions ?? []).filter(besides),
    workspaceKeys: (answer.workspaceKeys ?? []).filter(besides),
  };
}

export interface NextPayer {
  readonly payer: AgentPayer;
  readonly plan: SubscriptionKeySummary | undefined;
  readonly workspace: boolean;
}

export function nextPayer(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
  now: number = Date.now(),
): NextPayer | undefined {
  const credentials = payingCredentials(answer, provider);

  const back = (credential: Credential) =>
    planRoomResetsAt(rowOf(credential), now) ?? Number.MAX_SAFE_INTEGER;

  const next =
    credentials.find((credential) => hasRoom(rowOf(credential), now)) ??
    credentials.find((credential) => "key" in credential) ??
    credentials.toSorted((a, b) => back(a) - back(b))[0];

  if (next === undefined) return undefined;

  if ("plan" in next) {
    return {
      payer: planPayerOfHarness(harnessOfProvider(provider)),
      plan: next.plan,
      workspace: false,
    };
  }

  return {
    payer: AGENT_PAYER.API_KEY,
    plan: undefined,
    workspace: answer.workspaceKeys?.includes(next.key) === true,
  };
}

export interface ProviderUsage {
  readonly words: string;
  readonly usedPercent: number | undefined;
  readonly attention: boolean;
}

function soonestPlan(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
  now: number,
): SubscriptionKeySummary | undefined {
  const back = (plan: SubscriptionKeySummary) =>
    planRoomResetsAt(plan, now) ?? Number.MAX_SAFE_INTEGER;

  return plansOf(answer, provider)
    .filter((plan) => PAYING_STATUSES.includes(plan.status))
    .toSorted((a, b) => back(a) - back(b))[0];
}

export function providerUsage(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
  now: number = Date.now(),
  usedWords: (usedPercent: number) => string = percentWords,
): ProviderUsage | undefined {
  const out = outRows(answer, provider, now);

  if (out.length > 0) {
    const plan = soonestPlan(answer, provider, now);
    const until = soonestBack(out, now);
    const left = until === undefined ? undefined : spanText(until - now);
    const words = out.some((row) => atLimit(row, now)) ? ROOM_WORDS.LIMIT : ROOM_WORDS.CAP;

    return {
      words: left === undefined ? words : `${words}${ROOM_WORDS.JOINED}${left}`,
      usedPercent: plan === undefined ? undefined : fullestPercent(plan, now),
      attention: true,
    };
  }

  const next = nextPayer(answer, provider, now);

  if (next === undefined) return undefined;

  if (next.plan === undefined) {
    return { words: CREDENTIAL_WORDS.API_KEY, usedPercent: undefined, attention: false };
  }

  const usedPercent = fullestPercent(next.plan, now);

  if (usedPercent === undefined) {
    return { words: CREDENTIAL_WORDS.ACCEPTED, usedPercent, attention: false };
  }

  return {
    words: usedWords(usedPercent),
    usedPercent,
    attention: usedPercent >= (next.plan.stopAtPercent ?? FULL_PERCENT) - NEAR_PERCENT,
  };
}

export function planInUse(
  answer: Pick<ProviderKeysAnswer, "subscriptions">,
  provider: CredentialProvider,
  now: number,
): SubscriptionKeySummary | undefined {
  const plans = plansOf(answer, provider).filter((plan) => PAYING_STATUSES.includes(plan.status));

  return plans.find((plan) => hasRoom(plan, now)) ?? plans[0];
}

export interface PlanRing {
  readonly provider: CredentialProvider;
  readonly usedPercent: number;
}

export function planRings(
  answer: Pick<ProviderKeysAnswer, "subscriptions">,
  now: number,
): readonly PlanRing[] {
  return HARNESSES_DRAWN.flatMap((provider) => {
    const plan = planInUse(answer, provider, now);
    const usedPercent = plan === undefined ? undefined : fullestPercent(plan, now);

    return usedPercent === undefined ? [] : [{ provider, usedPercent }];
  });
}
