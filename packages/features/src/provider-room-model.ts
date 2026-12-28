import {
  CREDENTIAL_WORDS,
  type Credential,
  type CredentialProvider,
  credentialsOf,
  keysOf,
  plansOf,
} from "./agent-credentials-model.js";
import { AGENT_PAYER, type AgentPayer } from "./agent-wire.js";
import { harnessOfProvider, planPayerOfHarness } from "./harness-spec.js";
import { percentWords } from "./plan-usage-model.js";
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
import { dueText } from "./time-format.js";

const PAYING_STATUSES: readonly ProviderKeyStatus[] = [
  ...CONNECTED_PROVIDER_KEY_STATUSES,
  PROVIDER_KEY_STATUS.QUOTA_EXCEEDED,
];

const ROOM_WORDS = {
  ALL_AT_LIMITS: "All at their limits",
  ALL_AT_CAPS: "All stopped at their caps",
  ALL_OUT: "All at their limits or caps",
} as const;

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

export function providerOutOfRoomWords(
  answer: ProviderKeysAnswer,
  provider: CredentialProvider,
  now: number = Date.now(),
): string | undefined {
  const rows = payingCredentials(answer, provider).map(rowOf);
  const [first] = rows;

  if (first === undefined || rows.some((row) => hasRoom(row, now))) return undefined;

  if (rows.length === 1) return outOfRoomWords(first, now);

  const words = rows.every((row) => atLimit(row, now))
    ? ROOM_WORDS.ALL_AT_LIMITS
    : rows.some((row) => atLimit(row, now))
      ? ROOM_WORDS.ALL_OUT
      : ROOM_WORDS.ALL_AT_CAPS;

  return backWords(words, soonestBack(rows, now), now);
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
