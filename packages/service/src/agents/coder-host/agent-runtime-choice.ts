/**
 * agent-runtime-choice.ts -- the runtime a coding agent runs on, decided as it starts and changed only by a switch to another provider's model, and who pays for each of its turns, chosen afresh at every launch.
 *
 * An agent runs on a native harness when, and only when, that provider's
 * plan or the account's API key for it pays for it. The plan is offered to
 * every account that connected one of its subscriptions:
 *
 * - Claude Code, paid for by the account's Claude plan, on any Claude model,
 *   a fast version running with Claude Code's own fast mode on, where the
 *   account keeps a Claude setup-token.
 * - Codex, paid for by the account's ChatGPT plan, on the same terms for a
 *   GPT model, a fast version running on Codex's `fast` service tier and
 *   no Ultrafast one, which OpenAI limits to few plans (`accountFastOffer`), where the account
 *   keeps a ChatGPT sign-in (`chatgpt_oauth`)
 *   that OpenAI has not signed out and the deployment can still open.
 * - Gemini's `agy`, paid for by the account's Google AI plan on a Gemini
 *   model, where the account keeps the sign-in `agy`'s own login wrote
 *   (`gemini_plan`), not refused since and still opening under the
 *   deployment's ring, behind its workspace's `EXPERIMENT.GEMINI`
 *   (`gemini-sessions.ts`).
 *
 * A Start runs the agent on the plan where the account keeps a subscription
 * of it, and on the account's own API key for the model's provider
 * otherwise: on Claude Code, as its documented `ANTHROPIC_API_KEY`, for a
 * Claude model, and on Codex, as its provider's `env_key`, for a GPT model.
 * No new agent runs on the retired runtime, whose
 * agents are refused as ended (`runtime-sessions.ts`). Our own key
 * pays for no coding agent: an account with neither is refused by name
 * (`AgentCredentialMissing`, which names the provider), and connects one in
 * Settings › Agents. A brand-new account starts no coding agent until it
 * connects a subscription or saves an API key. On a Preview, the Preview's
 * stand-in key for the provider stands in, for an admin of ours alone, for an
 * API key the account has not saved or the Preview cannot open
 * (`accounts/own-api-key.ts`).
 *
 * The runtime is written on the agent's conversation as it starts, and
 * changes only where a switch to another provider's model moves the agent
 * to that provider's harness (`switch.ts`). Who pays is chosen again at each launch, a message to a warm
 * runner among them (`turnPayerOf`): the first credential of the
 * provider's, in the one order the account keeps its subscriptions of the
 * harness's plan and its API keys in, with room, a subscription having room
 * where it is signed in and its usage, read afresh where its last reading
 * is stale (`refreshStalePlanUsage`), says it is at no limit,
 * and a key unless its provider refused it or last refused it for quota or credit, so an
 * agent goes back to the top subscription as soon as its limit resets;
 * where none has room, its first key, which a turn finds topped up or not;
 * else a Preview's stand-in key; and where neither, the plan's refusal,
 * naming when its soonest limit resets. The payer and the subscription it names are written on the
 * agent as each launch chooses them, so a turn's limit is written to the
 * subscription it ran on, and a runner launched on another credential than
 * the choice now names is launched again (`runner-sessions.ts`'s
 * `staleWarm`).
 *
 * Where the agent runs is chosen beside it (`agentMachineChoice`): a Vercel
 * Sandbox, or, where the Start names one of the starter's machines, that
 * machine. Its machines are offered (`macOffers`) each that beat within
 * `THIS_MAC.FRESH`, and the agent is pinned to the one the Start named, once
 * it is checked to be among them. A local agent runs Claude Code, Codex on
 * a machine that registered a Codex it checked, or Cursor on a Mac that
 * registered the Cursor SDK it keeps; one on Codex or Cursor on a machine
 * with none, or on no harness at all, is refused by name. A local agent pays
 * by the same rule as a cloud one, the first credential with room in its
 * order, where its order is headed by its machine's own login to its harness
 * (`AGENT_PAYER.MAC_SIGN_IN`), so a Start on a machine needs no credential of
 * the account's (`localAgentRuntimeChoice`). Each launch runs on that login
 * unless it is at a limit whose reset is still ahead
 * (`device-login-limit-store.ts`), and then on the first of the account's
 * subscriptions and API keys, in the account's order, with room that the
 * machine's runner takes handed for one launch (`HANDED_TO_MACHINE`), on a
 * machine that registered it takes them (`DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS`);
 * where none has room, on the login, whose turn waits on its own reset
 * (`launchPayerOf`). A limit on the login is the machine's, written as a turn
 * on it ends at the limit, so every agent on that machine moves off it, and
 * comes back to it once the limit resets (`machineRoomAfterLimit`). A
 * Preview's stand-in key is ours and never handed to a member's machine
 * (`keyEnvironmentOn`).
 */

import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgentRouting, recordAgentPayer } from "@repo/database/models/agent-store";
import {
  deviceLoginLimitedUntil,
  recordDeviceLoginLimit,
} from "@repo/database/models/device-login-limit-store";
import { type Device, deviceLayout, devicesSeenSince } from "@repo/database/models/device-store";
import {
  type KeyRing,
  openProviderKey,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  listAccountProviderKeyRows,
  listProviderKeyRows,
  type ProviderKeyRow,
} from "@repo/database/models/provider-key-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentMachineKind,
  type AgentPayer,
  LOCAL_AGENT_REFUSAL,
  type LocalAgentRefusal,
  MAC_PRESENCE,
} from "@repo/features/agent-wire";
import {
  DEVICE_CAPABILITY,
  DEVICE_KIND,
  DEVICE_SETUP,
  type DeviceCapability,
  type DeviceSetup,
} from "@repo/features/device-agent-wire";
import { HARNESS_SPEC, harnessOfProvider, planPayerOfHarness } from "@repo/features/harness-spec";
import { type MacOffer, MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import {
  apiKeyName,
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  planLimitResetsAt,
  planNamesOf,
  planStanding,
  SUBSCRIPTION_KIND_PROVIDER,
} from "@repo/features/provider-key-wire";
import type { UsageLimitMove } from "@repo/wire/ui-messages";
import { Clock, Data, Duration, Effect, Option, type Redacted, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { previewKeysOf } from "../../accounts/own-api-key.js";
import { refreshStalePlanUsage, usageStale } from "../../accounts/plan-usage-refresh.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { type AccountFastOffer, providerModelOf } from "../../providers/model-catalog.js";
import { LaunchRefused } from "../machine/agent-machine.js";
import { PLAN_REFUSAL, type PlanRefusal } from "../sessions/agent-sessions.js";
import type { NativeRuntime } from "./native-runtime.js";

/** No credential of the account's pays for a coding agent on the provider's models: neither its subscription, selected in Settings, nor its API key. */
export class AgentCredentialMissing extends Data.TaggedError("AgentCredentialMissing")<{
  readonly provider: ModelProvider;
}> {}

/** A Start on This Mac that cannot run there, and why. */
export class LocalAgentRefused extends Data.TaggedError("LocalAgentRefused")<{
  readonly reason: LocalAgentRefusal;
}> {}

export const THIS_MAC = {
  /** How lately a Mac must have beaten for Start to offer it: one beat, and room for the next to arrive. */
  FRESH: Duration.millis(MAC_PRESENCE.FRESH_MS),
} as const;

/** Where a new agent runs: its machine, and the Mac a local agent is pinned to. */
export interface AgentMachineChoice {
  readonly machine: AgentMachineKind;
  readonly deviceId: string | undefined;
}

const IN_A_SANDBOX: AgentMachineChoice = {
  machine: AGENT_MACHINE.VERCEL,
  deviceId: undefined,
};

/** What a new agent runs on, a native harness and never the retired runtime, and who pays for it. The type keeps no payer readable for a row from before payers were recorded; a new agent always names one. */
export interface AgentRuntimeChoice {
  readonly runtime: NativeRuntime;
  readonly payer: AgentPayer | undefined;
}

/**
 * The runtime and payer the provider's API key runs its agents on: Claude
 * Code on the CLI's documented `ANTHROPIC_API_KEY`, Codex through its
 * provider's documented `env_key`, and Cursor on the only credential its
 * agents run on.
 */
function onApiKey(provider: ModelProvider): AgentRuntimeChoice {
  return { runtime: harnessOfProvider(provider), payer: AGENT_PAYER.API_KEY };
}

/**
 * The plan's runtime and payer for a model of the provider's: Claude Code
 * for Anthropic's, Codex for OpenAI's; Cursor keeps no plan, so its agents
 * run on its API key alone, and a Cursor agent with none is recorded on the
 * key it lacks.
 */
function onPlan(provider: ModelProvider): AgentRuntimeChoice {
  const runtime = harnessOfProvider(provider);

  return { runtime, payer: planPayerOfHarness(runtime) };
}

/** Who pays for an agent's turn, and which of its starter's subscriptions or API keys, by its row's id; a Preview's stand-in names none. */
export interface TurnPayer {
  readonly payer: AgentPayer;
  readonly subscriptionId: string | undefined;
}

/**
 * A machine's own login to its harness, which heads a local agent's order:
 * what a limit's notice calls it, and how long it is passed over after a
 * limit its harness named no reset for, before a launch tries it again.
 */
const MACHINE_LOGIN = {
  NAME: "this machine's sign-in",
  UNNAMED_RESET_HOLD: Duration.hours(1),
} as const;

/** A local agent's turn on its machine's own login, which names no credential of the account's. */
const ON_MACHINE_LOGIN: TurnPayer = { payer: AGENT_PAYER.MAC_SIGN_IN, subscriptionId: undefined };

/**
 * The kinds of the account's credentials a machine's runner takes handed
 * for one launch, in its harness's own variable: an API key, and a Claude
 * setup-token. Note that a ChatGPT plan is left out, because Codex signs in
 * on it from our token route, which never answers a machine's runner
 * (`runner-token-app.ts`), and a Google AI plan, because no machine runs
 * Gemini.
 */
const HANDED_TO_MACHINE: ReadonlySet<ProviderKeyKind> = new Set([
  PROVIDER_KEY_KIND.API_KEY,
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
]);

/**
 * The statuses of a subscription or an API key no turn runs on, each with
 * the plan's refusal it answers: its provider refused it or said the account
 * is not eligible, or the deployment cannot open it. The one rule a launch's
 * choice passes a credential over by (`keptPlans`, `hasRoom`) and a launch
 * or a message on a subscription is refused by (`subscriptionStanding`), so
 * a plan no launch would choose takes no message either.
 */
const UNUSABLE_STATUS: ReadonlyMap<string, PlanRefusal> = new Map([
  [PROVIDER_KEY_STATUS.INVALID, PLAN_REFUSAL.SIGNED_OUT],
  [PROVIDER_KEY_STATUS.INELIGIBLE, PLAN_REFUSAL.INELIGIBLE],
  [PROVIDER_KEY_STATUS.UNREADABLE, PLAN_REFUSAL.UNREADABLE],
]);

/**
 * The account's stored credentials of every kind, read once: what each
 * decision below is made from, so a request that makes several, such as the
 * models a start is offered and its payer, reads them in one statement.
 */
export type AccountKeyRows = readonly ProviderKeyRow[];

/** The account's credentials, as handed where a caller read them already, or read now. */
const keyRowsOf = (
  userId: string,
  rows: AccountKeyRows | undefined,
): Effect.Effect<AccountKeyRows, StoreFailure, DatabaseServices> =>
  rows === undefined ? listAccountProviderKeyRows(userId) : Effect.succeed(rows);

/**
 * The subscriptions of the plan the provider's harness launches on
 * (`HARNESS_SPEC`'s `plan`), as the account keeps them among `rows`, in the
 * account's order, or none where its harness keeps no plan, as Cursor's
 * keeps none. Note that each harness reads its own plan's kind alone, so a
 * ChatGPT sign-in never pays for a Cursor or a Gemini agent. A sealed
 * sign-in, a ChatGPT plan's or a Google AI plan's, must also open under the
 * deployment's ring as it stands, since a row sealed under a key since
 * rotated out still reads as its last stored status.
 */
function keptPlans(
  userId: string,
  provider: ModelProvider,
  ring: Redacted.Redacted | undefined,
  rows: AccountKeyRows,
): readonly ProviderKeyRow[] {
  const kind = HARNESS_SPEC[harnessOfProvider(provider)].plan;

  if (kind === undefined) return [];

  const owner = { userId, provider: SUBSCRIPTION_KIND_PROVIDER[kind], kind };
  const ofPlan = rows.filter((row) => row.kind === kind && row.provider === owner.provider);

  if (kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN) return ofPlan;

  const parsed = ring === undefined ? undefined : parseKeyRing(ring);

  if (parsed === undefined || Result.isFailure(parsed)) return [];

  return ofPlan.filter(
    (row) =>
      !UNUSABLE_STATUS.has(row.status) &&
      Result.isSuccess(openProviderKey(parsed.success, owner, row)),
  );
}

/**
 * Whether a credential has room for a turn at `now`: one its provider did
 * not refuse and the deployment can open, as `UNUSABLE_STATUS` says of a
 * sign-in and a key alike; a subscription its usage as last read says is
 * at no limit (`planStanding`), and a key its provider did not last refuse
 * for quota, nor at a limit whose named reset is still to come (a Gemini
 * key's, `gemini-moments.ts`). Note that a launch falls back to the first
 * key where no key has room (`turnPayerOf`), as before.
 */
const hasRoom = (row: ProviderKeyRow, now: number): boolean =>
  !UNUSABLE_STATUS.has(row.status) &&
  planStanding(row, now) !== PROVIDER_KEY_STATUS.LIMIT_REACHED &&
  (row.kind !== PROVIDER_KEY_KIND.API_KEY || row.status !== PROVIDER_KEY_STATUS.QUOTA_EXCEEDED);

/**
 * The subscription a turn is refused on where none has room and no key
 * pays: the one whose named reset comes soonest, so the refusal names the
 * earliest time a turn could run again; else the first.
 */
function soonestReset(plans: readonly ProviderKeyRow[], now: number): ProviderKeyRow | undefined {
  let soonest: { readonly row: ProviderKeyRow; readonly resetsAt: number } | undefined;

  for (const row of plans) {
    const resetsAt = planLimitResetsAt(row, now);

    if (resetsAt !== undefined && (soonest === undefined || resetsAt < soonest.resetsAt)) {
      soonest = { row, resetsAt };
    }
  }

  return soonest?.row ?? plans[0];
}

/**
 * Whether an API key pays for the account's agents on the provider's
 * harness: its own, saved among `rows`, or on a Preview, the Preview's
 * stand-in for the provider where the account is an admin of ours, which its
 * launch spends where its own is missing or unreadable
 * (`accounts/own-api-key.ts`).
 */
const keepsApiKey = (
  userId: string,
  provider: ModelProvider,
  rows: AccountKeyRows,
  environment: HostedEnvironmentValues | undefined,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> => {
  if (rows.some((row) => row.kind === PROVIDER_KEY_KIND.API_KEY && row.provider === provider)) {
    return Effect.succeed(true);
  }

  if (environment === undefined) return Effect.succeed(false);

  return Effect.map(
    previewKeysOf(userId, environment),
    (standIns) => standIns[provider] !== undefined,
  );
};

/** The provider of a model the catalog offers; every model a Start accepted has one, so none is a defect. */
const providerOfModel = (model: string): Effect.Effect<ModelProvider> => {
  const named = providerModelOf(model);

  return named === undefined
    ? Effect.die(new Error(`no provider for the model ${model}`))
    : Effect.succeed(named.provider);
};

/** The deployment's environment, where it has one: the key ring a sealed sign-in opens under, and a Preview's stand-in keys. */
const deploymentEnvironment = Effect.map(
  Effect.serviceOption(HostedEnvironment),
  Option.getOrUndefined,
);

/** The runtime and payer of a new agent of the account's on a model of the provider's, by what it keeps among `rows`, or refused where no credential of the account's pays, as above. */
const providerRuntimeChoice = Effect.fnUntraced(function* (
  userId: string,
  provider: ModelProvider,
  rows: AccountKeyRows,
): Effect.fn.Return<AgentRuntimeChoice, StoreFailure | AgentCredentialMissing, DatabaseServices> {
  const environment = yield* deploymentEnvironment;
  const plans = keptPlans(userId, provider, environment?.providerKeyEncryptionKeys, rows);

  if (plans.length > 0) return onPlan(provider);

  // Our key pays for no coding agent, so an account with no API key of the provider's is refused by name.
  if (!(yield* keepsApiKey(userId, provider, rows, environment)))
    return yield* Effect.fail(new AgentCredentialMissing({ provider }));

  return onApiKey(provider);
});

/**
 * The runtime and payer of a new agent of the account's on the model given,
 * as above, decided from `rows` where the caller read them already.
 */
export const agentRuntimeChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  model: string,
  rows?: AccountKeyRows,
): Effect.fn.Return<AgentRuntimeChoice, StoreFailure | AgentCredentialMissing, DatabaseServices> {
  const provider = yield* providerOfModel(model);

  return yield* providerRuntimeChoice(userId, provider, yield* keyRowsOf(userId, rows));
});

/**
 * The runtime a model's agent runs on, Claude Code for a Claude model and
 * Codex for a GPT model, whoever pays for it: all an agent started from
 * another reads before its machine is known (`takeover.ts`'s
 * `landedInheriting`), which a credential never changes.
 */
export const modelRuntimeOf = (model: string): Effect.Effect<NativeRuntime> =>
  Effect.map(providerOfModel(model), harnessOfProvider);

/**
 * The runtime and payer of a new local agent on the model given: the
 * model's harness, on the login of the machine it runs on, which needs no
 * credential of the account's.
 */
export const localAgentRuntimeChoice = (model: string): Effect.Effect<AgentRuntimeChoice> =>
  Effect.map(modelRuntimeOf(model), (runtime) => ({ runtime, payer: AGENT_PAYER.MAC_SIGN_IN }));

/** The model providers a Mac may run a Start of, those of each harness a member's Mac runs: Claude Code's, Codex's on a Mac that checked a Codex (`runsCodex`), and Cursor's on a Mac that keeps Cursor's SDK (`runsCursor`). */
const MAC_PROVIDERS: readonly ModelProvider[] = Object.values(RUNNER_HARNESS)
  .filter((harness) => HARNESS_SPEC[harness].onMac)
  .map((harness) => HARNESS_SPEC[harness].provider);

/** Whether the Mac runs Codex agents: it registered a Codex it checked against the pin. */
const runsCodex = (device: Device): boolean => device.codexExecutable !== null;

/** Whether the Mac runs Cursor agents: it registered a Cursor SDK it checked against the pin, which a Linux host and a host from before it never do. */
const runsCursor = (device: Device): boolean => device.cursorSdk !== null;

/** Whether the machine runs a Start of the provider's models: Claude Code's anywhere, Codex's where it checked a Codex, Cursor's where it keeps Cursor's SDK, and Gemini's nowhere yet. */
function macRunsProvider(device: Device, provider: ModelProvider): boolean {
  switch (provider) {
    case MODEL_PROVIDER.ANTHROPIC:
      return true;
    case MODEL_PROVIDER.OPENAI:
      return runsCodex(device);
    case MODEL_PROVIDER.CURSOR:
      return runsCursor(device);
    case MODEL_PROVIDER.GOOGLE:
      return false;
  }
}

/**
 * The devices a task of the account's may run its agents on, as the menus
 * offer them: each device it registered, the latest beat first, with its
 * kind and last beat, so a device away now is offered but drawn away, and
 * the providers an agent on it runs (`macRunsProvider`), whatever the
 * account saved in the app, since its agents run on its own logins. Only one
 * that beat within `THIS_MAC.FRESH` takes a task's Runs on or an agent
 * (`freshOffer`).
 * Note that every one is offered by name rather than one as This Mac,
 * because the service cannot tell which device the asking window runs on,
 * and a web tab runs on none.
 */
export const macOffers = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
): Effect.fn.Return<readonly MacOffer[], StoreFailure, DatabaseServices> {
  const registered = yield* devicesSeenSince(userId, new Date(0));

  return registered.map((device) => ({
    deviceId: device.id,
    name: device.name,
    providers: MAC_PROVIDERS.filter((provider) => macRunsProvider(device, provider)),
    // Note that every device runs the host program, so each is offered as a host; the device row keeps no kind.
    kind: DEVICE_KIND.HOST,
    platform: device.platform,
    seenAt: device.lastSeenAt.getTime(),
    ...(device.setup === null ? undefined : { setup: device.setup }),
    ...(device.setupFailure === null ? undefined : { setupFailure: device.setupFailure }),
    ...(device.machineId === null ? undefined : { machineId: device.machineId }),
    ...(device.model === null ? undefined : { model: device.model }),
  }));
});

/** Why a Mac that lists no provider of the runtime's refuses its Start: Codex or Cursor not had there yet, or Gemini, which no Mac runs yet; Claude Code, which every Mac runs, never so. */
const MISSING_HARNESS_REFUSAL = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: LOCAL_AGENT_REFUSAL.NO_HARNESS,
  [CONVERSATION_RUNTIME.CODEX]: LOCAL_AGENT_REFUSAL.CODEX,
  [CONVERSATION_RUNTIME.CURSOR]: LOCAL_AGENT_REFUSAL.CURSOR,
  [CONVERSATION_RUNTIME.GEMINI]: LOCAL_AGENT_REFUSAL.NO_HARNESS,
} as const satisfies Record<NativeRuntime, LocalAgentRefusal>;

/** Why a device still setting itself up takes no agent, by where its setup stands. */
const SETUP_REFUSAL = {
  [DEVICE_SETUP.PREPARING]: LOCAL_AGENT_REFUSAL.PREPARING,
  [DEVICE_SETUP.FAILED]: LOCAL_AGENT_REFUSAL.SETUP_FAILED,
} as const satisfies Record<DeviceSetup, LocalAgentRefusal>;

/** The offer of the account's device `deviceId` names where it beat within `THIS_MAC.FRESH`; none for another account's, one never registered, or one away. */
const freshOffer = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  deviceId: string | null | undefined,
): Effect.fn.Return<MacOffer | undefined, StoreFailure, DatabaseServices> {
  if (deviceId === null || deviceId === undefined) return undefined;
  const now = yield* Clock.currentTimeMillis;
  const since = now - Duration.toMillis(THIS_MAC.FRESH);

  return (yield* macOffers(userId)).find(
    (each) => each.deviceId === deviceId && (each.seenAt ?? 0) >= since,
  );
});

/**
 * Where a new agent of the account's runs on the runtime given, as its
 * Start asks: a sandbox where it asks for none, or the Mac it names, where
 * that Mac is one the account is offered and there now (`freshOffer`) and lists the
 * provider the runtime runs; refused by name otherwise: a Mac that is
 * another account's or is not there as away, Codex on a Mac that runs none,
 * and an agent in a repository on a host from before it works in every
 * repository on its own GitHub sign-in (`DEVICE_CAPABILITY.GITHUB_SIGN_IN`),
 * whose launch would ask for a token the service never hands a device.
 */
export const agentMachineChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  asked: {
    readonly machine?: AgentMachineKind | undefined;
    readonly deviceId?: string | undefined;
  },
  runtime: NativeRuntime,
  inRepository: boolean,
): Effect.fn.Return<AgentMachineChoice, StoreFailure | LocalAgentRefused, DatabaseServices> {
  if (asked.machine !== AGENT_MACHINE.DEVICE) return IN_A_SANDBOX;
  const offer = yield* freshOffer(userId, asked.deviceId);

  if (offer === undefined) {
    return yield* new LocalAgentRefused({ reason: LOCAL_AGENT_REFUSAL.MAC_AWAY });
  }

  if (offer.setup !== undefined) {
    return yield* new LocalAgentRefused({ reason: SETUP_REFUSAL[offer.setup] });
  }

  // Note that a Mac runs only the providers it lists, so Codex or Cursor on one that lists none of theirs is refused by its harness's name.
  if (!offer.providers.includes(HARNESS_SPEC[runtime].provider)) {
    return yield* new LocalAgentRefused({ reason: MISSING_HARNESS_REFUSAL[runtime] });
  }

  if (inRepository && !(yield* signsInOwnGithub(userId, offer.deviceId))) {
    return yield* new LocalAgentRefused({ reason: LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN });
  }

  return { machine: AGENT_MACHINE.DEVICE, deviceId: offer.deviceId };
});

/**
 * Why the account's device would refuse an agent on the runtime given, as a
 * Start on it is refused where it lists none of the runtime's provider
 * (`MISSING_HARNESS_REFUSAL`), whether or not it beats now, since an agent
 * already on it waits for it; none where it runs that harness.
 */
export const deviceHarnessRefusal = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  deviceId: string,
  runtime: NativeRuntime,
): Effect.fn.Return<LocalAgentRefusal | undefined, StoreFailure, DatabaseServices> {
  const offer = (yield* macOffers(userId)).find((each) => each.deviceId === deviceId);

  if (offer?.providers.includes(HARNESS_SPEC[runtime].provider) === true) return undefined;

  return MISSING_HARNESS_REFUSAL[runtime];
});

/** Whether the account's device registered the capability, as its host last registered it. */
const deviceRegistered = (userId: string, deviceId: string, capability: DeviceCapability) =>
  Effect.map(deviceLayout(userId, deviceId), (standing) =>
    Option.exists(standing, (device) => device.capabilities.includes(capability)),
  );

/** Whether the account's device registered that it launches an agent on its own GitHub sign-in (`DEVICE_CAPABILITY.GITHUB_SIGN_IN`). */
const signsInOwnGithub = (userId: string, deviceId: string) =>
  deviceRegistered(userId, deviceId, DEVICE_CAPABILITY.GITHUB_SIGN_IN);

/** A provider's credentials in the order they pay in, the first first: by position, then the earlier added. */
const byPlace = (a: ProviderKeyRow, b: ProviderKeyRow): number =>
  a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime();

/** The provider's API keys the account saved among `rows`, in the order they pay in. */
const keysOf = (provider: ModelProvider, rows: AccountKeyRows): readonly ProviderKeyRow[] =>
  rows
    .filter((row) => row.kind === PROVIDER_KEY_KIND.API_KEY && row.provider === provider)
    .toSorted(byPlace);

/** The provider's subscriptions a launch may run on and its API keys, in the one order they pay in. */
const payersOf = Effect.fnUntraced(function* (
  userId: string,
  provider: ModelProvider,
): Effect.fn.Return<
  {
    readonly rows: AccountKeyRows;
    readonly plans: readonly ProviderKeyRow[];
    readonly ordered: readonly ProviderKeyRow[];
    readonly environment: HostedEnvironmentValues | undefined;
    readonly now: number;
  },
  StoreFailure,
  DatabaseServices
> {
  const rows = yield* keyRowsOf(userId, undefined);
  const environment = yield* deploymentEnvironment;
  const now = yield* Clock.currentTimeMillis;
  const plans = keptPlans(userId, provider, environment?.providerKeyEncryptionKeys, rows);
  const ordered = [...plans, ...keysOf(provider, rows)].toSorted(byPlace);

  return { rows, plans, ordered, environment, now };
});

/**
 * The first of the provider's payers among `ordered` (`payersOf`) with room
 * (`hasRoom`), passing over the one `passedOver` names; none where none has.
 * Both a launch's choice (`turnPayerOf`) and a limit's move
 * (`roomAfterLimit`) take it, so a limit's notice names the payer the
 * relaunch runs on.
 */
function firstPayerRow(
  ordered: readonly ProviderKeyRow[],
  now: number,
  passedOver?: string,
): ProviderKeyRow | undefined {
  return ordered.find((row) => row.id !== passedOver && hasRoom(row, now));
}

/** The payer of a turn on the account's credential `row` of the provider's: its API key, or the plan its harness launches on. */
function rowPayer(provider: ModelProvider, row: ProviderKeyRow): TurnPayer {
  return row.kind === PROVIDER_KEY_KIND.API_KEY
    ? { payer: AGENT_PAYER.API_KEY, subscriptionId: row.id }
    : { payer: planPayerOfHarness(harnessOfProvider(provider)), subscriptionId: row.id };
}

/**
 * The plans among `ordered` whose usage a launch at `now` reads afresh
 * before it chooses (`usageStale`): those ahead of the first payer with
 * room on a reading it needs not make again, since the choice never turns
 * on one past it, and never one its provider refused, which it passes over
 * whatever its usage.
 */
function plansToRead(ordered: readonly ProviderKeyRow[], now: number): readonly ProviderKeyRow[] {
  const toRead: ProviderKeyRow[] = [];

  for (const row of ordered) {
    const stale = usageStale(row, now);

    if (!stale && hasRoom(row, now)) break;

    if (stale && !UNUSABLE_STATUS.has(row.status)) toRead.push(row);
  }

  return toRead;
}

/**
 * Who would pay for the next turn of the account's agents on the provider's
 * harness, as above, chosen now and written nowhere: the first of its
 * subscriptions and its saved API keys, in the account's order, with room;
 * else its first key; else a Preview's stand-in key; else the plan on the
 * subscription whose limit resets soonest, or its first, whose own refusal
 * the harness answers in the plan's words, as it would with no subscription
 * at all.
 */
export const nextTurnPayerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  provider: ModelProvider,
): Effect.fn.Return<TurnPayer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  // Note that a plan's room is read from its usage, so a stale reading of a plan the choice may take is asked afresh first, and read again where it was.
  const stood = yield* payersOf(userId, provider);
  const asked = yield* refreshStalePlanUsage(userId, plansToRead(stood.ordered, stood.now));

  const { rows, plans, ordered, environment, now } = asked
    ? yield* payersOf(userId, provider)
    : stood;

  const first = firstPayerRow(ordered, now) ?? keysOf(provider, rows)[0];

  if (first !== undefined) return rowPayer(provider, first);

  return (yield* keepsApiKey(userId, provider, rows, environment))
    ? { payer: AGENT_PAYER.API_KEY, subscriptionId: undefined }
    : {
        payer: planPayerOfHarness(harnessOfProvider(provider)),
        subscriptionId: soonestReset(plans, now)?.id,
      };
});

/** Who pays for the next turn of the account's agent on the provider's harness, chosen now as `nextTurnPayerOf` chooses it, and written on the agent (`recordAgentPayer`). */
const turnPayerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  provider: ModelProvider,
): Effect.fn.Return<TurnPayer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  const chosen = yield* nextTurnPayerOf(userId, provider);
  yield* recordAgentPayer(userId, agentId, chosen.payer, chosen.subscriptionId ?? null);

  return chosen;
});

/**
 * A local agent's order on its machine, past the machine's own login that
 * heads it: when that login is at a limit until, where that is still ahead;
 * and the account's credentials of the provider's the machine's runner
 * takes handed (`HANDED_TO_MACHINE`), in the account's order, none on a
 * machine that never registered it takes them.
 */
interface MachineOrder {
  readonly loginLimitedUntil: number | undefined;
  readonly handed: readonly ProviderKeyRow[];
  readonly rows: AccountKeyRows;
  readonly now: number;
}

/** The order a local agent on the account's machine pays in, as `MachineOrder` says, read now. */
const machineOrderOf = Effect.fnUntraced(function* (
  userId: string,
  deviceId: string | null | undefined,
  provider: ModelProvider,
): Effect.fn.Return<MachineOrder, StoreFailure, DatabaseServices> {
  const now = yield* Clock.currentTimeMillis;

  if (deviceId === null || deviceId === undefined) {
    return { loginLimitedUntil: undefined, handed: [], rows: [], now };
  }

  const runtime = harnessOfProvider(provider);
  const limited = yield* deviceLoginLimitedUntil(userId, deviceId, runtime, new Date(now));
  const loginLimitedUntil = limited?.getTime();

  if (!(yield* deviceRegistered(userId, deviceId, DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS))) {
    return { loginLimitedUntil, handed: [], rows: [], now };
  }

  const { rows, ordered } = yield* payersOf(userId, provider);
  const handed = ordered.filter((row) => HANDED_TO_MACHINE.has(row.kind));

  return { loginLimitedUntil, handed, rows, now };
});

/**
 * Who would pay for the next turn of a local agent on the account's
 * machine, chosen now and written nowhere: its machine's own login while it
 * is at no limit; else the first of the account's credentials the machine
 * takes handed with room, as `nextTurnPayerOf` chooses among them; else the
 * login all the same, whose turn waits on its own reset as it always has.
 */
const machineTurnPayerOf = Effect.fnUntraced(function* (
  userId: string,
  deviceId: string | null | undefined,
  provider: ModelProvider,
): Effect.fn.Return<TurnPayer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  const stood = yield* machineOrderOf(userId, deviceId, provider);

  if (stood.loginLimitedUntil === undefined) return ON_MACHINE_LOGIN;

  // Note that a plan's room is read from its usage, so a stale reading is asked afresh first, as a cloud launch asks it.
  const asked = yield* refreshStalePlanUsage(userId, plansToRead(stood.handed, stood.now));
  const { handed, now } = asked ? yield* machineOrderOf(userId, deviceId, provider) : stood;
  const first = firstPayerRow(handed, now);

  return first === undefined ? ON_MACHINE_LOGIN : rowPayer(provider, first);
});

/**
 * Who pays for the next turn of the account's agent, chosen now and written
 * on the agent: a local agent's as `machineTurnPayerOf` chooses it, its
 * machine's own login first; any other's as `turnPayerOf` chooses it.
 */
export const launchPayerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "id" | "machine" | "deviceId">,
  provider: ModelProvider,
): Effect.fn.Return<TurnPayer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  if (agent.machine !== AGENT_MACHINE.DEVICE) return yield* turnPayerOf(userId, agent.id, provider);
  const chosen = yield* machineTurnPayerOf(userId, agent.deviceId, provider);
  yield* recordAgentPayer(userId, agent.id, chosen.payer, chosen.subscriptionId ?? null);

  return chosen;
});

/** A plan or API key among `rows` named as Settings names it (`planNamesOf`, `apiKeyName`). */
function payerNameOf(provider: ModelProvider, rows: AccountKeyRows, row: ProviderKeyRow): string {
  if (row.kind === PROVIDER_KEY_KIND.API_KEY) return apiKeyName(row);

  const plans = rows.filter(
    (each) => each.provider === provider && each.kind !== PROVIDER_KEY_KIND.API_KEY,
  );

  const names = planNamesOf(
    provider,
    plans.map((each) => ({
      id: each.id,
      label: each.label ?? undefined,
      email: each.accountEmail ?? undefined,
      addedAt: each.createdAt.getTime(),
    })),
  );

  return names.get(row.id) ?? PLAN_NAME[provider];
}

/**
 * Where a turn cut short on the credential named, a subscription at its
 * limit or a key out of quota, may go on with another payer at once: the
 * next with room, as `turnPayerOf` would choose the next launch's
 * (`firstPayerRow`, past the one cut short), or, where the account saved no
 * API key of the provider, a Preview's stand-in; each named as Settings
 * names it, for the notice the turn leaves where it moved. None where no
 * other payer has room. Note that the one cut short is passed over by name,
 * since the turn's own word on it may not be written yet; where none is
 * named, as for an agent no launch recorded the credential of, none is
 * passed over and the plan is named by its provider, since a guess may pass
 * over a plan with room, and the next launch chooses and records its own.
 */
export const roomAfterLimit = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  provider: ModelProvider,
  limitedSubscriptionId: string | undefined,
): Effect.fn.Return<UsageLimitMove | undefined, StoreFailure, DatabaseServices> {
  const { rows, ordered, environment, now } = yield* payersOf(userId, provider);
  const limited = rows.find((row) => row.id === limitedSubscriptionId);
  const from = limited === undefined ? PLAN_NAME[provider] : payerNameOf(provider, rows, limited);
  const next = firstPayerRow(ordered, now, limitedSubscriptionId);

  if (next !== undefined) return { from, to: payerNameOf(provider, rows, next) };

  if (keysOf(provider, rows).length > 0) return undefined;

  if (!(yield* keepsApiKey(userId, provider, rows, environment))) return undefined;

  // Note that a Preview's stand-in key has no row, so it is named as any API key.
  return { from, to: "API key" };
});

/**
 * When the soonest limit among the account's other subscriptions of the
 * plan resets, past the one named as `roomAfterLimit` passes it over, none
 * where none is named, so a turn no payer has room for now knows the
 * earliest it could go on; none where no other subscription is at a limit
 * that names its reset.
 */
export const soonestResetBeside = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  provider: ModelProvider,
  limitedSubscriptionId: string | undefined,
): Effect.fn.Return<number | undefined, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, undefined);
  const environment = yield* deploymentEnvironment;
  const now = yield* Clock.currentTimeMillis;
  const plans = keptPlans(userId, provider, environment?.providerKeyEncryptionKeys, rows);

  const resets = plans.flatMap((row) => {
    const resetsAt = row.id === limitedSubscriptionId ? undefined : planLimitResetsAt(row, now);

    return resetsAt === undefined ? [] : [resetsAt];
  });

  return resets.length === 0 ? undefined : Math.min(...resets);
});

/** What a turn cut short at a limit may go on with: the payer it moves to at once, as its notice names the move, or else when the soonest other limit resets. */
export interface AfterLimit {
  readonly moved?: UsageLimitMove | undefined;
  readonly resetsBeside?: number | undefined;
}

/**
 * Where a local agent's turn cut short at a limit may go on, by its order
 * on its machine (`machineOrderOf`), as `roomAfterLimit` answers a cloud
 * agent's. A limit on the machine's own login is written first, as the
 * machine's, until the reset its harness named, or `UNNAMED_RESET_HOLD`
 * from now where it named none, which never shortens a reset named before,
 * so the relaunch and every other agent on the machine pass it over. Note
 * that the hold only steers launches: a turn no other payer has room for
 * waits on a reset a harness named, and on no guess, so one whose login
 * named none ends asking for a message, as it did before. The turn moves to the next payer in the order
 * with room past the one cut short: the login, back at no limit, where it
 * was another; else the first of the credentials the machine takes handed
 * (`firstPayerRow`). Where none has room, it names when the soonest other
 * limit in the order resets, the login's among them, so the turn waits for
 * it; none where none names a reset.
 */
export const machineRoomAfterLimit = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  deviceId: string | null | undefined,
  provider: ModelProvider,
  cutShort: TurnPayer,
  loginResetsAt: number | undefined,
): Effect.fn.Return<AfterLimit, StoreFailure, DatabaseServices> {
  const onLogin = cutShort.payer === AGENT_PAYER.MAC_SIGN_IN;

  if (onLogin && deviceId !== null && deviceId !== undefined) {
    const now = yield* Clock.currentTimeMillis;
    const resetsAt = loginResetsAt ?? now + Duration.toMillis(MACHINE_LOGIN.UNNAMED_RESET_HOLD);

    yield* recordDeviceLoginLimit(userId, deviceId, harnessOfProvider(provider), {
      resetsAt: new Date(resetsAt),
      named: loginResetsAt !== undefined,
    });
  }

  const { loginLimitedUntil, handed, rows, now } = yield* machineOrderOf(
    userId,
    deviceId,
    provider,
  );

  const passedOver = onLogin ? undefined : cutShort.subscriptionId;
  const cutShortRow = rows.find((row) => row.id === passedOver);

  const from = onLogin
    ? MACHINE_LOGIN.NAME
    : cutShortRow === undefined
      ? PLAN_NAME[provider]
      : payerNameOf(provider, rows, cutShortRow);

  // Note that the login heads the order, so a turn cut short past it goes back to it as soon as it is at no limit.
  if (!onLogin && loginLimitedUntil === undefined) {
    return { moved: { from, to: MACHINE_LOGIN.NAME } };
  }

  const next = firstPayerRow(handed, now, passedOver);

  if (next !== undefined) return { moved: { from, to: payerNameOf(provider, rows, next) } };

  const resets = [
    onLogin ? undefined : loginLimitedUntil,
    ...handed.flatMap((row) => (row.id === passedOver ? [] : [planLimitResetsAt(row, now)])),
  ].filter((at) => at !== undefined);

  return { resetsBeside: resets.length === 0 ? undefined : Math.min(...resets) };
});

/**
 * The deployment's key ring, which every sealed credential opens under,
 * from the keys it is configured with; a launch is refused where it has
 * none. Note that the refusal names no plan, because a missing ring is the
 * deployment's fault, not the account's: it answers as the service
 * unavailable and is reported, rather than telling the member to sign in
 * again to a plan that is fine.
 */
export const keyRingOf = (
  keys: Redacted.Redacted | undefined,
): Effect.Effect<KeyRing, LaunchRefused> => {
  const parsed = keys === undefined ? undefined : parseKeyRing(keys);

  return parsed === undefined || Result.isFailure(parsed)
    ? Effect.fail(new LaunchRefused({ reason: "no key ring" }))
    : Effect.succeed(parsed.success);
};

/** The deployment's key ring, as `keyRingOf` reads it from the deployment's environment. */
export const deploymentKeyRing: Effect.Effect<KeyRing, LaunchRefused, HostedEnvironment> =
  Effect.gen(function* () {
    return yield* keyRingOf((yield* HostedEnvironment).providerKeyEncryptionKeys);
  });

/**
 * The account's subscription of the plan the runtime launches on, by its
 * id, or the account's first where none is named, where it may pay a turn
 * now: refused in the plan's words where it is gone, where its status is
 * one no turn runs on (`UNUSABLE_STATUS`), or where it is at a limit whose
 * named reset is still ahead. A launch on the plan and every message to a
 * live runner on it ask it (`planStandsAhead`), so a plan another agent's
 * turn found refused stops this agent's too.
 */
export const subscriptionStanding = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  runtime: NativeRuntime,
  subscriptionId: string | undefined,
): Effect.fn.Return<ProviderKeyRow, StoreFailure | LaunchRefused, DatabaseServices> {
  const kind = HARNESS_SPEC[runtime].plan;

  const rows =
    kind === undefined
      ? []
      : (yield* listProviderKeyRows(userId, kind)).filter(
          (each) => each.provider === SUBSCRIPTION_KIND_PROVIDER[kind],
        );

  const row =
    subscriptionId === undefined ? rows[0] : rows.find((each) => each.id === subscriptionId);

  if (row === undefined) {
    return yield* new LaunchRefused({
      reason: "no subscription",
      planRefusal: PLAN_REFUSAL.SIGNED_OUT,
    });
  }

  const refusal = UNUSABLE_STATUS.get(row.status);

  if (refusal !== undefined) {
    return yield* new LaunchRefused({ reason: `subscription ${row.status}`, planRefusal: refusal });
  }

  const planResetsAt = planLimitResetsAt(row, yield* Clock.currentTimeMillis);

  if (planResetsAt !== undefined) {
    return yield* new LaunchRefused({
      reason: "plan limit reached",
      planRefusal: PLAN_REFUSAL.LIMIT_REACHED,
      planResetsAt,
    });
  }

  return row;
});

/** Who pays for the agent's turns and on which subscription, as its latest launch chose them (`launchPayerOf`); none for an agent from before payers were. */
export const recordedPayer = (
  userId: string,
  agentId: string,
): Effect.Effect<
  { readonly payer: AgentPayer | undefined; readonly subscriptionId: string | undefined },
  StoreFailure,
  DatabaseServices
> =>
  Effect.map(readAgentRouting(userId, agentId), (routing) => ({
    payer: Option.getOrUndefined(Option.flatMapNullishOr(routing, (row) => row.payer)),
    subscriptionId: Option.getOrUndefined(
      Option.flatMapNullishOr(routing, (row) => row.subscriptionId),
    ),
  }));

/**
 * Whether a message may go to the agent's live runner as its plan stands,
 * asked ahead of every message on every harness: the subscription its
 * latest launch recorded is asked as the harness asks it (`standing`), so a
 * message to a runner on a refused, ineligible, unreadable, or limited plan
 * is refused as a launch would be, unless another payer has room
 * (`roomAfterLimit`), as the turn's relaunch on that payer would choose it,
 * which the message then reaches. A runner idle on another credential than
 * a launch would now choose is launched again before it gets here
 * (`staleWarm`). An agent on its starter's API key has no plan to ask, and
 * its runner holds what it launched with; one with no payer recorded, from
 * before payers were, is asked as the plan's. A local agent is never refused
 * here, because its machine's own login pays where nothing else has room,
 * its turn waiting on that login's reset (`machineTurnPayerOf`).
 */
export const planStandsAhead = <E, R>(
  userId: string,
  agent: Pick<Agent, "id" | "machine">,
  provider: ModelProvider,
  standing: (subscriptionId: string | undefined) => Effect.Effect<unknown, E | LaunchRefused, R>,
): Effect.Effect<void, E | StoreFailure | LaunchRefused, R | DatabaseServices> =>
  Effect.gen(function* () {
    if (agent.machine === AGENT_MACHINE.DEVICE) return;
    const recorded = yield* recordedPayer(userId, agent.id);

    if (recorded.payer === AGENT_PAYER.API_KEY) return;
    yield* standing(recorded.subscriptionId).pipe(
      Effect.catchTag("LaunchRefused", (refused) =>
        Effect.flatMap(roomAfterLimit(userId, provider, recorded.subscriptionId), (room) =>
          room ? Effect.void : Effect.fail(refused),
        ),
      ),
    );
  });

/**
 * The provider whose credential an agent lacks to take a message, or none
 * where it may: an agent last on its starter's API key needs a credential of
 * its model's provider, the key or a subscription its next launch turns to
 * (`turnPayerOf`); one on its plan is the plan's, which refuses by its own
 * words; and a local agent lacks none, since its machine's own login pays
 * where the account's credentials do not (`machineTurnPayerOf`).
 */
export const messageCredentialMissing = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "userId" | "model" | "machine">,
  routing: { readonly payer: AgentPayer | null },
): Effect.fn.Return<ModelProvider | undefined, StoreFailure, DatabaseServices> {
  if (routing.payer !== AGENT_PAYER.API_KEY || agent.machine === AGENT_MACHINE.DEVICE) {
    return undefined;
  }

  const provider = yield* providerOfModel(agent.model);

  return (yield* unconnectedProviders(agent.userId)).has(provider) ? provider : undefined;
});

/**
 * The providers none of whose models a Start of the account's would run,
 * since no credential of its pays for them, as `agentRuntimeChoice` decides
 * it; the menus mark those models rather than let a Start fail late, and the
 * account's default never moves to one of them.
 */
export const unconnectedProviders = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  read?: AccountKeyRows,
): Effect.fn.Return<ReadonlySet<ModelProvider>, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, read);
  const missing = new Set<ModelProvider>();

  for (const provider of Object.values(MODEL_PROVIDER)) {
    const paid = yield* providerRuntimeChoice(userId, provider, rows).pipe(
      Effect.as(true),
      Effect.catchTag("AgentCredentialMissing", () => Effect.succeed(false)),
    );

    if (!paid) missing.add(provider);
  }

  return missing;
});

/** The kinds of credential that may pay for an account's agent, as a tool names them: never which one, nor anything of it. */
export const PAYER_KIND = {
  SUBSCRIPTION: "subscription",
  API_KEY: "api_key",
} as const;

export type PayerKind = (typeof PAYER_KIND)[keyof typeof PAYER_KIND];

/**
 * The kinds of credential the account keeps that may pay for its agents on
 * each provider's models, as `providerRuntimeChoice` reads them: a
 * subscription where one of its plans is kept (Cursor keeps none), an API
 * key where one is saved or a Preview's stand-in answers for it; none where
 * nothing pays, as `unconnectedProviders` marks it.
 */
export const providerPayerKinds = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  read?: AccountKeyRows,
): Effect.fn.Return<
  ReadonlyMap<ModelProvider, readonly PayerKind[]>,
  StoreFailure,
  DatabaseServices
> {
  const rows = yield* keyRowsOf(userId, read);
  const environment = yield* deploymentEnvironment;
  const ring = environment?.providerKeyEncryptionKeys;
  const kinds = new Map<ModelProvider, readonly PayerKind[]>();

  for (const provider of Object.values(MODEL_PROVIDER)) {
    const plan = keptPlans(userId, provider, ring, rows).length > 0;

    const key = yield* keepsApiKey(userId, provider, rows, environment);

    kinds.set(provider, [
      ...(plan ? [PAYER_KIND.SUBSCRIPTION] : []),
      ...(key ? [PAYER_KIND.API_KEY] : []),
    ]);
  }

  return kinds;
});

/** The models offered the account, each of a provider no credential of its pays for marked so (`unconnectedProviders`). */
export const markedUnconnected = /* @__PURE__ */ Effect.fnUntraced(function* <
  Model extends { readonly provider: ModelProvider },
>(
  userId: string,
  offered: readonly Model[],
  rows?: AccountKeyRows,
): Effect.fn.Return<readonly Model[], StoreFailure, DatabaseServices> {
  const missing = yield* unconnectedProviders(userId, rows);

  if (missing.size === 0) return offered;

  return offered.map((model) =>
    missing.has(model.provider) ? { ...model, credentialMissing: true } : model,
  );
});

/**
 * Which fast and Ultrafast versions the account is offered
 * (`offeredToAccount`): by the Anthropic key its steps run on, and whether
 * its ChatGPT plan pays for its GPT agents, as Start would choose it here,
 * since Codex runs an Ultrafast version on an OpenAI API key alone and one
 * it cannot run is never offered.
 */
export const accountFastOffer = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  read?: AccountKeyRows,
): Effect.fn.Return<AccountFastOffer, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, read);

  // Whether the account's own Anthropic key may run fast mode, as its row says, readable or not.
  const anthropic = rows.find(
    (row) =>
      row.kind === PROVIDER_KEY_KIND.API_KEY && row.provider === PROVIDER_KEY_PROVIDER.ANTHROPIC,
  )?.fastAccess;

  const ring = (yield* deploymentEnvironment)?.providerKeyEncryptionKeys;
  const plans = keptPlans(userId, MODEL_PROVIDER.OPENAI, ring, rows);

  return { anthropic: anthropic ?? undefined, chatGptPlan: plans.length > 0 };
});
