import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  AGENT_PLACE,
  type AgentMachinePlace,
  agentPlaceOf,
} from "@repo/database/models/agent-place";
import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import {
  deviceLoginLimitedUntil,
  recordDeviceLoginLimit,
} from "@repo/database/models/device-login-limit-store";
import {
  type Device,
  deviceLayout,
  devicesSeenSince,
  teammateDevicesSeenSince,
} from "@repo/database/models/device-store";
import {
  type KeyRing,
  openProviderKey,
  PROVIDER_KEY_UNREADABLE,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  listAccountProviderKeyRows,
  listProviderKeyRows,
  listWorkspaceProviderKeyRows,
  type ProviderKeyRow,
} from "@repo/database/models/provider-key-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import {
  AGENT_KIND,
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
import { hostVersionMeets } from "@repo/features/host-wire";
import { effortFor } from "@repo/features/model-effort";
import {
  type MacOffer,
  MODEL_PROVIDER,
  MODEL_PROVIDERS,
  type ModelProvider,
  type TeammateMac,
} from "@repo/features/models-wire";
import {
  apiKeyName,
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  planLimitResetsAt,
  planNamesOf,
  planRoomResetsAt,
  planStanding,
  planStopped,
  SUBSCRIPTION_KIND_PROVIDER,
} from "@repo/features/provider-key-wire";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import type { UsageLimitMove } from "@repo/wire/ui-messages";
import { Clock, Data, Duration, Effect, Option, type Redacted, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type AccountKeyEnvironment,
  API_KEY_LOOKUP,
  type ApiKeyLookup,
  agentApiKeyOf,
  apiKeyLookupOf,
  KEY_REACH,
  type KeyReach,
  keyEnvironmentOn,
  keyReachedFrom,
  openStoredProviderKey,
  previewKeysOf,
} from "../../accounts/own-api-key.js";
import { refreshStalePlanUsage, usageDue } from "../../accounts/plan-usage-refresh.js";
import {
  HostedEnvironment,
  type HostedEnvironmentValues,
  PREVIEW_API_KEY_ENVIRONMENT,
} from "../../environment.js";
import { type AccountFastOffer, providerModelOf } from "../../providers/model-catalog.js";
import { SUPPORTED_MODELS } from "../../providers/supported-models.js";
import { LaunchRefused } from "../machine/agent-machine.js";
import { runsInSandbox, runsOnHostVm, type SandboxedAgent } from "../machine/in-sandbox.js";
import { KEY_REFUSAL, PLAN_REFUSAL, type PlanRefusal } from "../sessions/agent-sessions.js";
import type { NativeRuntime } from "./native-runtime.js";

export class AgentCredentialMissing extends Data.TaggedError("AgentCredentialMissing")<{
  readonly provider: ModelProvider;
}> {}

export class AgentApiKeyUnreadable extends Data.TaggedError("AgentApiKeyUnreadable")<{}> {}

export class LocalAgentRefused extends Data.TaggedError("LocalAgentRefused")<{
  readonly reason: LocalAgentRefusal;
}> {}

export const THIS_MAC = {
  FRESH: Duration.millis(MAC_PRESENCE.FRESH_MS),
} as const;

export interface AgentMachineChoice {
  readonly machine: AgentMachineKind;
  readonly deviceId: string | undefined;
  readonly sandboxProvider: SandboxProviderKey | null;
}

const IN_A_SANDBOX: AgentMachineChoice = {
  machine: AGENT_MACHINE.VERCEL,
  deviceId: undefined,
  sandboxProvider: null,
};

export interface AgentRuntimeChoice {
  readonly runtime: NativeRuntime;
  readonly payer: AgentPayer | undefined;
}

function onApiKey(provider: ModelProvider): AgentRuntimeChoice {
  return { runtime: harnessOfProvider(provider), payer: AGENT_PAYER.API_KEY };
}

function onPlan(provider: ModelProvider): AgentRuntimeChoice {
  const runtime = harnessOfProvider(provider);

  return { runtime, payer: planPayerOfHarness(runtime) };
}

export interface TurnPayer {
  readonly payer: AgentPayer;
  readonly subscriptionId: string | undefined;
}

const MACHINE_LOGIN = {
  NAME: "this machine's sign-in",
  UNNAMED_RESET_HOLD: Duration.hours(1),
} as const;

const GATEWAY_HOST_FLOOR = "0.23.0";

const HOST_VM_GATEWAY_HOST_FLOOR = "0.24.0";

const ON_MACHINE_LOGIN: TurnPayer = { payer: AGENT_PAYER.MAC_SIGN_IN, subscriptionId: undefined };

const HANDED_TO_MACHINE: ReadonlySet<ProviderKeyKind> = new Set([
  PROVIDER_KEY_KIND.API_KEY,
  PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
]);

const UNUSABLE_STATUS: ReadonlyMap<string, PlanRefusal> = new Map([
  [PROVIDER_KEY_STATUS.INVALID, PLAN_REFUSAL.SIGNED_OUT],
  [PROVIDER_KEY_STATUS.INELIGIBLE, PLAN_REFUSAL.INELIGIBLE],
  [PROVIDER_KEY_STATUS.UNREADABLE, PLAN_REFUSAL.UNREADABLE],
]);

export type AccountKeyRows = readonly ProviderKeyRow[];

const keyRowsOf = (
  userId: string,
  workspaceId: string,
  rows: AccountKeyRows | undefined,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
): Effect.Effect<AccountKeyRows, StoreFailure, DatabaseServices> => {
  if (rows !== undefined) return Effect.succeed(rows);

  if (lookup === API_KEY_LOOKUP.ACCOUNT_ONLY) {
    return listAccountProviderKeyRows(userId, workspaceId);
  }

  if (lookup === API_KEY_LOOKUP.WORKSPACE_ONLY) {
    return listWorkspaceProviderKeyRows(workspaceId);
  }

  return Effect.map(
    Effect.all([
      listAccountProviderKeyRows(userId, workspaceId),
      listWorkspaceProviderKeyRows(workspaceId),
    ]),
    ([account, workspace]) => [...account, ...workspace],
  );
};

function listOffers(offeredModels: readonly string[] | null, model: string): boolean {
  const named = providerModelOf(model);

  return offeredModels === null || named === undefined || offeredModels.includes(named.modelId);
}

const planOffers = (row: ProviderKeyRow, model: string): boolean =>
  listOffers(row.offeredModels, model);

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

  const parsed = parseKeyRing(ring);

  if (Result.isFailure(parsed)) return [];

  return ofPlan.filter(
    (row) =>
      !UNUSABLE_STATUS.has(row.status) &&
      Result.isSuccess(openProviderKey(parsed.success, owner, row)),
  );
}

const hasRoom = (row: ProviderKeyRow, now: number): boolean =>
  !UNUSABLE_STATUS.has(row.status) &&
  planStanding(row, now) !== PROVIDER_KEY_STATUS.LIMIT_REACHED &&
  !planStopped(row, now) &&
  (row.kind !== PROVIDER_KEY_KIND.API_KEY || row.status !== PROVIDER_KEY_STATUS.QUOTA_EXCEEDED);

function planOutOfRoom(plans: readonly ProviderKeyRow[], now: number): ProviderKeyRow | undefined {
  const outOfRoom = plans.filter((row) => !UNUSABLE_STATUS.has(row.status) && !hasRoom(row, now));
  let soonest: { readonly row: ProviderKeyRow; readonly resetsAt: number } | undefined;

  for (const row of outOfRoom) {
    const resetsAt = planRoomResetsAt(row, now);

    if (resetsAt !== undefined && (soonest === undefined || resetsAt < soonest.resetsAt)) {
      soonest = { row, resetsAt };
    }
  }

  return soonest?.row ?? outOfRoom[0];
}

const keepsApiKey = (
  userId: string,
  provider: ModelProvider,
  rows: AccountKeyRows,
  environment: AccountKeyEnvironment | undefined,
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

const apiKeyOnHostVm = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
  environment: AccountKeyEnvironment,
  reach: KeyReach,
  lookup: ApiKeyLookup,
): Effect.fn.Return<
  void,
  StoreFailure | AgentCredentialMissing | AgentApiKeyUnreadable,
  DatabaseServices
> {
  const key = yield* agentApiKeyOf(
    userId,
    workspaceId,
    provider,
    environment,
    reach,
    undefined,
    lookup,
  );

  if (key === undefined) return yield* Effect.fail(new AgentCredentialMissing({ provider }));

  if (key === PROVIDER_KEY_UNREADABLE) return yield* Effect.fail(new AgentApiKeyUnreadable());
});

const providerOfModel = (model: string): Effect.Effect<ModelProvider> => {
  const named = providerModelOf(model);

  return named === undefined
    ? Effect.die(new Error(`no provider for the model ${model}`))
    : Effect.succeed(named.provider);
};

const deploymentEnvironment = Effect.map(
  Effect.serviceOption(HostedEnvironment),
  Option.getOrUndefined,
);

const paysOnStandIn = (
  userId: string,
  provider: ModelProvider,
  environment: AccountKeyEnvironment | undefined,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> =>
  environment === undefined
    ? Effect.succeed(false)
    : Effect.map(
        previewKeysOf(userId, environment),
        (standIns) => standIns[provider] !== undefined,
      );

const PREVIEW_PAYER = {
  OFF: "off",
  STAND_IN: "stand-in",
  NOT_CONFIGURED: "not-configured",
  ADMIN_ONLY: "admin-only",
} as const;

type PreviewPayer = (typeof PREVIEW_PAYER)[keyof typeof PREVIEW_PAYER];

const PAID_ON_PREVIEW_KEY_ALONE: ReadonlySet<ModelProvider> = new Set(
  MODEL_PROVIDERS.filter((provider) => provider !== MODEL_PROVIDER.CURSOR),
);

const previewPayerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  provider: ModelProvider,
  place: SandboxedAgent,
): Effect.fn.Return<PreviewPayer, StoreFailure, DatabaseServices> {
  const deployment = yield* deploymentEnvironment;

  if (
    deployment?.onPreview !== true ||
    !runsInSandbox(place) ||
    !PAID_ON_PREVIEW_KEY_ALONE.has(provider)
  ) {
    return PREVIEW_PAYER.OFF;
  }

  const environment = keyEnvironmentOn(place, deployment);

  if (environment.previewApiKeys[provider] === undefined) return PREVIEW_PAYER.NOT_CONFIGURED;

  return (yield* previewKeysOf(userId, environment))[provider] === undefined
    ? PREVIEW_PAYER.ADMIN_ONLY
    : PREVIEW_PAYER.STAND_IN;
});

const PREVIEW_REFUSAL_REASON = {
  [PREVIEW_PAYER.NOT_CONFIGURED]: "is not configured for this agent's machine",
  [PREVIEW_PAYER.ADMIN_ONLY]: "is spent only by an admin's account",
} as const;

function previewRefusal(
  provider: ModelProvider,
  standing: keyof typeof PREVIEW_REFUSAL_REASON,
): LaunchRefused {
  return new LaunchRefused({
    reason: `Preview API key ${PREVIEW_API_KEY_ENVIRONMENT[provider]} ${PREVIEW_REFUSAL_REASON[standing]}; a Preview never falls back to an account's plan or saved key`,
    keyRefusal: KEY_REFUSAL.MISSING,
  });
}

type RuntimeChoiceFailure = StoreFailure | AgentCredentialMissing | AgentApiKeyUnreadable;

type AgentStanding = SandboxedAgent & { readonly deviceId?: string | null | undefined };

type PlacedAgent = AgentStanding & Partial<Pick<Agent, "kind" | "credentialSource">>;

const providerRuntimeChoice = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
  rows: AccountKeyRows,
  place: PlacedAgent,
): Effect.fn.Return<AgentRuntimeChoice, RuntimeChoiceFailure, DatabaseServices> {
  const deployment = yield* deploymentEnvironment;
  const environment = deployment === undefined ? undefined : keyEnvironmentOn(place, deployment);
  const onPreview = yield* previewPayerOf(userId, provider, place);

  if (onPreview === PREVIEW_PAYER.STAND_IN) return onApiKey(provider);

  if (onPreview !== PREVIEW_PAYER.OFF) {
    return yield* Effect.fail(new AgentCredentialMissing({ provider }));
  }

  if (yield* paysOnStandIn(userId, provider, environment)) return onApiKey(provider);
  const plans = keptPlans(userId, provider, environment?.providerKeyEncryptionKeys, rows);

  if (plans.length > 0) return onPlan(provider);

  if (runsOnHostVm(place) && environment !== undefined) {
    yield* apiKeyOnHostVm(
      userId,
      workspaceId,
      provider,
      environment,
      yield* keyReachOf(userId, place),
      apiKeyLookupOf(place),
    );

    return onApiKey(provider);
  }

  if (!(yield* keepsApiKey(userId, provider, rows, environment)))
    return yield* Effect.fail(new AgentCredentialMissing({ provider }));

  return onApiKey(provider);
});

export const placedRuntimeChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  model: string,
  rows: AccountKeyRows | undefined,
  place: PlacedAgent,
): Effect.fn.Return<AgentRuntimeChoice, RuntimeChoiceFailure, DatabaseServices> {
  const provider = yield* providerOfModel(model);

  return yield* providerRuntimeChoice(
    userId,
    workspaceId,
    provider,
    yield* keyRowsOf(userId, workspaceId, rows, apiKeyLookupOf(place)),
    place,
  );
});

export const agentRuntimeChoice = (
  userId: string,
  workspaceId: string,
  model: string,
  rows?: AccountKeyRows,
): Effect.Effect<AgentRuntimeChoice, StoreFailure | AgentCredentialMissing, DatabaseServices> =>
  Effect.catchTag(
    placedRuntimeChoice(userId, workspaceId, model, rows, {}),
    "AgentApiKeyUnreadable",
    (unread) => Effect.die(unread),
  );

export const modelRuntimeOf = (model: string): Effect.Effect<NativeRuntime> =>
  Effect.map(providerOfModel(model), harnessOfProvider);

export const localAgentRuntimeChoice = (model: string): Effect.Effect<AgentRuntimeChoice> =>
  Effect.map(modelRuntimeOf(model), (runtime) => ({ runtime, payer: AGENT_PAYER.MAC_SIGN_IN }));

const MAC_PROVIDERS: readonly ModelProvider[] = Object.values(RUNNER_HARNESS)
  .filter((harness) => HARNESS_SPEC[harness].onMac)
  .map((harness) => HARNESS_SPEC[harness].provider);

const runsCodex = (device: Device): boolean => device.codexExecutable !== null;

const runsCursor = (device: Device): boolean => device.cursorSdk !== null;

const runsGemini = (device: Device): boolean => device.agyExecutable !== null;

function macRunsProvider(device: Device, provider: ModelProvider): boolean {
  switch (provider) {
    case MODEL_PROVIDER.ANTHROPIC:
      return true;
    case MODEL_PROVIDER.OPENAI:
      return runsCodex(device);
    case MODEL_PROVIDER.CURSOR:
      return runsCursor(device);
    case MODEL_PROVIDER.GOOGLE:
      return runsGemini(device);
  }
}

const runsAgentsWhenPicked = (device: Device): boolean => device.agentsPausedAt === null;

function offerOf(device: Device): MacOffer {
  return {
    deviceId: device.id,
    name: device.name,
    providers: MAC_PROVIDERS.filter((provider) => macRunsProvider(device, provider)),
    kind: DEVICE_KIND.HOST,
    platform: device.platform,
    seenAt: device.lastSeenAt.getTime(),
    ...(device.setup === null ? undefined : { setup: device.setup }),
    ...(device.setupFailure === null ? undefined : { setupFailure: device.setupFailure }),
    ...(device.machineId === null ? undefined : { machineId: device.machineId }),
    ...(device.model === null ? undefined : { model: device.model }),
    ...(runsAgentsWhenPicked(device) ? undefined : { paused: true }),
  };
}

export const macOffers = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
): Effect.fn.Return<readonly MacOffer[], StoreFailure, DatabaseServices> {
  return (yield* devicesSeenSince(yield* memberDb(userId), new Date(0))).map(offerOf);
});

export const macProvidersOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  deviceId: string,
): Effect.fn.Return<readonly ModelProvider[], StoreFailure, DatabaseServices> {
  const offer = (yield* macOffers(userId)).find((each) => each.deviceId === deviceId);

  return offer?.providers ?? [];
});

export const teammateMacOffers = /* @__PURE__ */ Effect.fnUntraced(function* (
  readerId: string,
): Effect.fn.Return<readonly TeammateMac[], StoreFailure, DatabaseServices> {
  const now = yield* Clock.currentTimeMillis;
  const since = new Date(now - Duration.toMillis(THIS_MAC.FRESH));
  const rows = yield* teammateDevicesSeenSince(yield* memberDb(readerId), since);

  if (rows.length === 0) return [];
  const names = yield* readAccountNames([...new Set(rows.map((row) => row.userId))]);
  const offers = new Map<string, TeammateMac>();

  for (const { workspaceId, ...device } of rows) {
    const kept = offers.get(device.id);

    if (kept !== undefined) {
      offers.set(device.id, { ...kept, workspaceIds: [...kept.workspaceIds, workspaceId] });
      continue;
    }

    offers.set(device.id, {
      ...offerOf(device),
      owner: { userId: device.userId, name: names.get(device.userId) ?? "" },
      workspaceIds: [workspaceId],
    });
  }

  return [...offers.values()];
});

export const workspaceMacOffers = (readerId: string, workspaceId: string) =>
  Effect.map(teammateMacOffers(readerId), (offers) =>
    offers.filter((offer) => offer.workspaceIds.includes(workspaceId)),
  );

const SETUP_REFUSAL = {
  [DEVICE_SETUP.PREPARING]: LOCAL_AGENT_REFUSAL.PREPARING,
  [DEVICE_SETUP.FAILED]: LOCAL_AGENT_REFUSAL.SETUP_FAILED,
} as const satisfies Record<DeviceSetup, LocalAgentRefusal>;

const freshDevice = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  place: AgentMachinePlace,
): Effect.fn.Return<Device | undefined, StoreFailure, DatabaseServices> {
  if (place.kind !== AGENT_PLACE.DEVICE) return undefined;
  const now = yield* Clock.currentTimeMillis;
  const since = new Date(now - Duration.toMillis(THIS_MAC.FRESH));

  return (yield* devicesSeenSince(yield* memberDb(userId), since)).find(
    (each) => each.id === place.deviceId,
  );
});

export const agentMachineChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  asked: {
    readonly machine?: AgentMachineKind | undefined;
    readonly deviceId?: string | undefined;
    readonly sandboxProvider?: SandboxProviderKey | null | undefined;
  },
  runtime: NativeRuntime,
  inRepository: boolean,
): Effect.fn.Return<AgentMachineChoice, StoreFailure | LocalAgentRefused, DatabaseServices> {
  if (asked.machine !== AGENT_MACHINE.DEVICE) return IN_A_SANDBOX;
  const device = yield* freshDevice(userId, agentPlaceOf(asked));

  if (device === undefined) {
    return yield* new LocalAgentRefused({ reason: LOCAL_AGENT_REFUSAL.MAC_AWAY });
  }

  if (!runsAgentsWhenPicked(device)) {
    return yield* new LocalAgentRefused({ reason: LOCAL_AGENT_REFUSAL.PAUSED });
  }

  if (asked.sandboxProvider === SANDBOX_PROVIDER.HOST) {
    return {
      machine: AGENT_MACHINE.DEVICE,
      deviceId: device.id,
      sandboxProvider: SANDBOX_PROVIDER.HOST,
    };
  }

  const offer = offerOf(device);

  if (offer.setup !== undefined) {
    return yield* new LocalAgentRefused({ reason: SETUP_REFUSAL[offer.setup] });
  }

  if (!offer.providers.includes(HARNESS_SPEC[runtime].provider)) {
    return yield* new LocalAgentRefused({ reason: HARNESS_SPEC[runtime].missingOnMac });
  }

  if (inRepository && !(yield* signsInOwnGithub(userId, offer.deviceId))) {
    return yield* new LocalAgentRefused({ reason: LOCAL_AGENT_REFUSAL.GITHUB_SIGN_IN });
  }

  return { machine: AGENT_MACHINE.DEVICE, deviceId: offer.deviceId, sandboxProvider: null };
});

export const deviceHarnessRefusal = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  deviceId: string,
  runtime: NativeRuntime,
): Effect.fn.Return<LocalAgentRefusal | undefined, StoreFailure, DatabaseServices> {
  const offer = (yield* macOffers(userId)).find((each) => each.deviceId === deviceId);

  if (offer?.providers.includes(HARNESS_SPEC[runtime].provider) === true) return undefined;

  return HARNESS_SPEC[runtime].missingOnMac;
});

const ownLayoutOf = (userId: string, deviceId: string) =>
  Effect.flatMap(memberDb(userId), (db) => deviceLayout(db, deviceId));

const deviceRegistered = (userId: string, deviceId: string, capability: DeviceCapability) =>
  Effect.map(ownLayoutOf(userId, deviceId), (standing) =>
    Option.exists(standing, (device) => device.capabilities.includes(capability)),
  );

export const hostMeets = (userId: string, place: AgentMachinePlace, floor: string) => {
  if (place.kind !== AGENT_PLACE.DEVICE) return Effect.succeed(false);

  return Effect.map(ownLayoutOf(userId, place.deviceId), (standing) => {
    const version = Option.getOrUndefined(standing)?.version;

    return version !== null && version !== undefined && hostVersionMeets(version, floor);
  });
};

export const keyReachOf = (
  userId: string,
  agent: AgentStanding,
): Effect.Effect<KeyReach, StoreFailure, DatabaseServices> => {
  if (runsOnHostVm(agent)) {
    return Effect.map(
      hostMeets(userId, agentPlaceOf(agent), HOST_VM_GATEWAY_HOST_FLOOR),
      (meets) => (meets ? KEY_REACH.HOST_VM : KEY_REACH.CLOUD),
    );
  }

  if (runsInSandbox(agent)) return Effect.succeed(KEY_REACH.CLOUD);

  return Effect.map(hostMeets(userId, agentPlaceOf(agent), GATEWAY_HOST_FLOOR), (meets) =>
    meets ? KEY_REACH.MACHINE : KEY_REACH.NO_GATEWAY,
  );
};

const signsInOwnGithub = (userId: string, deviceId: string) =>
  deviceRegistered(userId, deviceId, DEVICE_CAPABILITY.GITHUB_SIGN_IN);

const scopeRank = (row: ProviderKeyRow): number => (row.userId === null ? 1 : 0);

const byPlace = (a: ProviderKeyRow, b: ProviderKeyRow): number =>
  scopeRank(a) - scopeRank(b) ||
  a.position - b.position ||
  a.createdAt.getTime() - b.createdAt.getTime();

const isGateway = (row: ProviderKeyRow | undefined): boolean =>
  row !== undefined && row.baseUrl !== null;

const keysOf = (provider: ModelProvider, rows: AccountKeyRows): readonly ProviderKeyRow[] =>
  rows
    .filter((row) => row.kind === PROVIDER_KEY_KIND.API_KEY && row.provider === provider)
    .toSorted(byPlace);

function usableKeys(
  userId: string,
  provider: ModelProvider,
  reach: KeyReach,
  keyRing: Redacted.Redacted | undefined,
  rows: AccountKeyRows,
): readonly ProviderKeyRow[] {
  const reached = keysOf(provider, rows).filter(keyReachedFrom(reach));
  const ring = parseKeyRing(keyRing);

  const readable = Result.isFailure(ring)
    ? []
    : reached.filter((row) => Result.isSuccess(openStoredProviderKey(ring.success, userId, row)));

  return readable.length > 0 ? readable : reached;
}

const payersOf = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
  reach: KeyReach,
  lookup: ApiKeyLookup,
  model: string | undefined,
): Effect.fn.Return<
  {
    readonly rows: AccountKeyRows;
    readonly plans: readonly ProviderKeyRow[];
    readonly keys: readonly ProviderKeyRow[];
    readonly ordered: readonly ProviderKeyRow[];
    readonly environment: HostedEnvironmentValues | undefined;
    readonly now: number;
  },
  StoreFailure,
  DatabaseServices
> {
  const rows = yield* keyRowsOf(userId, workspaceId, undefined, lookup);
  const environment = yield* deploymentEnvironment;
  const now = yield* Clock.currentTimeMillis;

  const kept = keptPlans(userId, provider, environment?.providerKeyEncryptionKeys, rows);
  const offering = kept.filter((row) => model === undefined || planOffers(row, model));

  const keys = usableKeys(userId, provider, reach, environment?.providerKeyEncryptionKeys, rows);

  const plans = offering.length > 0 || keys.length > 0 ? offering : kept;
  const ordered = [...plans, ...keys].toSorted(byPlace);

  return { rows, plans, keys, ordered, environment, now };
});

function firstPayerRow(
  ordered: readonly ProviderKeyRow[],
  now: number,
  passedOver?: string,
): ProviderKeyRow | undefined {
  return ordered.find((row) => row.id !== passedOver && hasRoom(row, now));
}

function rowPayer(provider: ModelProvider, row: ProviderKeyRow): TurnPayer {
  return row.kind === PROVIDER_KEY_KIND.API_KEY
    ? { payer: AGENT_PAYER.API_KEY, subscriptionId: row.id }
    : { payer: planPayerOfHarness(harnessOfProvider(provider)), subscriptionId: row.id };
}

function plansToRead(ordered: readonly ProviderKeyRow[], now: number): readonly ProviderKeyRow[] {
  const toRead: ProviderKeyRow[] = [];

  for (const row of ordered) {
    const due = usageDue(row, now);

    if (!due && hasRoom(row, now)) break;

    if (due && !UNUSABLE_STATUS.has(row.status)) toRead.push(row);
  }

  return toRead;
}

export const nextTurnPayerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
  reach: KeyReach,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
  model?: string,
): Effect.fn.Return<TurnPayer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  const stood = yield* payersOf(userId, workspaceId, provider, reach, lookup, model);
  const asked = yield* refreshStalePlanUsage(userId, plansToRead(stood.ordered, stood.now));

  const { rows, plans, keys, ordered, environment, now } = asked
    ? yield* payersOf(userId, workspaceId, provider, reach, lookup, model)
    : stood;

  const first =
    firstPayerRow(ordered, now) ??
    keys.find((row) => !UNUSABLE_STATUS.has(row.status)) ??
    planOutOfRoom(plans, now) ??
    keys[0];

  if (first !== undefined) return rowPayer(provider, first);

  return lookup === API_KEY_LOOKUP.WORKSPACE_ONLY ||
    (yield* keepsApiKey(userId, provider, rows, environment))
    ? { payer: AGENT_PAYER.API_KEY, subscriptionId: undefined }
    : {
        payer: planPayerOfHarness(harnessOfProvider(provider)),
        subscriptionId: plans[0]?.id,
      };
});

function includedModelBeside(
  provider: ModelProvider,
  excluded: string,
  offers: (model: string) => boolean,
): string | null {
  const plan = HARNESS_SPEC[harnessOfProvider(provider)].plan;

  if (plan === undefined) return null;
  const excludedId = providerModelOf(excluded)?.modelId;

  const included = SUPPORTED_MODELS.filter(
    (each) =>
      each.provider === provider &&
      each.credentials.includes(plan) &&
      providerModelOf(each.id)?.modelId !== excludedId &&
      offers(each.id),
  );

  return (included.find((each) => each.featured === true) ?? included[0])?.id ?? null;
}

interface FallingAgent extends Pick<Agent, "userId" | "organizationId" | "model">, AgentStanding {
  readonly kind?: Agent["kind"] | undefined;
  readonly credentialSource?: Agent["credentialSource"] | undefined;
}

export const planFallbackOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: FallingAgent,
): Effect.fn.Return<string | null, StoreFailure, DatabaseServices> {
  if (agent.kind !== AGENT_KIND.MANAGER || !runsInSandbox(agent)) return null;
  const { userId, organizationId, model } = agent;
  const provider = yield* providerOfModel(model);
  const reach = yield* keyReachOf(userId, agent);
  const lookup = apiKeyLookupOf(agent);

  const { plans, keys, environment } = yield* payersOf(
    userId,
    organizationId,
    provider,
    reach,
    lookup,
    undefined,
  );

  if (plans.length === 0 || keys.length > 0 || plans.some((row) => planOffers(row, model))) {
    return null;
  }

  const placed = environment === undefined ? undefined : keyEnvironmentOn(agent, environment);

  if (yield* paysOnStandIn(userId, provider, placed)) return null;

  return includedModelBeside(provider, model, (each) => plans.some((row) => planOffers(row, each)));
});

export const fallbackAfterExclusion = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: FallingAgent,
  listed: readonly string[] | undefined,
): Effect.fn.Return<string | null, StoreFailure, DatabaseServices> {
  if (agent.kind !== AGENT_KIND.MANAGER) return null;
  const { userId, organizationId, model } = agent;
  const provider = yield* providerOfModel(model);

  if (listed !== undefined) {
    return includedModelBeside(provider, model, (each) => listOffers(listed, each));
  }

  const reach = yield* keyReachOf(userId, agent);

  const { plans } = yield* payersOf(
    userId,
    organizationId,
    provider,
    reach,
    apiKeyLookupOf(agent),
    undefined,
  );

  return includedModelBeside(
    provider,
    model,
    (each) => plans.length === 0 || plans.some((row) => planOffers(row, each)),
  );
});

export function onFallbackModel<
  A extends Pick<Agent, "model" | "effort"> & Partial<Pick<Agent, "fallbackModel">>,
>(agent: A): A {
  const fallback = SUPPORTED_MODELS.find((each) => each.id === agent.fallbackModel);

  if (fallback === undefined) return agent;

  return {
    ...agent,
    model: fallback.id,
    effort: effortFor(fallback.efforts, agent.effort, fallback.defaultEffort) ?? agent.effort,
  };
}

interface MachineOrder {
  readonly loginLimitedUntil: number | undefined;
  readonly handed: readonly ProviderKeyRow[];
  readonly rows: AccountKeyRows;
  readonly now: number;
}

const machineOrderOf = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  place: AgentMachinePlace,
  provider: ModelProvider,
  lookup: ApiKeyLookup,
): Effect.fn.Return<MachineOrder, StoreFailure, DatabaseServices> {
  const now = yield* Clock.currentTimeMillis;

  if (place.kind !== AGENT_PLACE.DEVICE) {
    return { loginLimitedUntil: undefined, handed: [], rows: [], now };
  }

  const { deviceId } = place;
  const runtime = harnessOfProvider(provider);
  const limited = yield* deviceLoginLimitedUntil(userId, deviceId, runtime);
  const loginLimitedUntil = limited?.getTime();

  if (!(yield* deviceRegistered(userId, deviceId, DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS))) {
    return { loginLimitedUntil, handed: [], rows: [], now };
  }

  const reach = yield* keyReachOf(userId, { machine: AGENT_MACHINE.DEVICE, deviceId });

  const { rows, ordered } = yield* payersOf(
    userId,
    workspaceId,
    provider,
    reach,
    lookup,
    undefined,
  );

  const handed = ordered.filter((row) => HANDED_TO_MACHINE.has(row.kind));

  return { loginLimitedUntil, handed, rows, now };
});

const machineTurnPayerOf = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  place: AgentMachinePlace,
  provider: ModelProvider,
  lookup: ApiKeyLookup,
): Effect.fn.Return<TurnPayer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  const stood = yield* machineOrderOf(userId, workspaceId, place, provider, lookup);

  if (stood.loginLimitedUntil === undefined) return ON_MACHINE_LOGIN;

  const asked = yield* refreshStalePlanUsage(userId, plansToRead(stood.handed, stood.now));

  const { handed, now } = asked
    ? yield* machineOrderOf(userId, workspaceId, place, provider, lookup)
    : stood;

  const first = firstPayerRow(handed, now);

  return first === undefined ? ON_MACHINE_LOGIN : rowPayer(provider, first);
});

export const launchPayerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "id" | "deviceId" | "organizationId" | "model"> &
    Partial<Pick<Agent, "kind" | "credentialSource">> &
    SandboxedAgent,
  provider: ModelProvider,
): Effect.fn.Return<
  TurnPayer,
  StoreFailure | LaunchRefused,
  DatabaseServices | HttpClient.HttpClient
> {
  const workspaceId = agent.organizationId;
  const lookup = apiKeyLookupOf(agent);

  if (runsInSandbox(agent)) {
    const deployment = yield* deploymentEnvironment;
    const environment = deployment === undefined ? undefined : keyEnvironmentOn(agent, deployment);
    const onPreview = yield* previewPayerOf(userId, provider, agent);

    if (onPreview === PREVIEW_PAYER.NOT_CONFIGURED || onPreview === PREVIEW_PAYER.ADMIN_ONLY) {
      return yield* previewRefusal(provider, onPreview);
    }

    if (
      onPreview === PREVIEW_PAYER.STAND_IN ||
      (yield* paysOnStandIn(userId, provider, environment))
    ) {
      return { payer: AGENT_PAYER.API_KEY, subscriptionId: undefined };
    }

    return yield* nextTurnPayerOf(
      userId,
      workspaceId,
      provider,
      yield* keyReachOf(userId, agent),
      lookup,
      agent.model,
    );
  }

  return yield* machineTurnPayerOf(userId, workspaceId, agentPlaceOf(agent), provider, lookup);
});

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

export const roomAfterLimit = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
  reach: KeyReach,
  limitedSubscriptionId: string | undefined,
  lookup: ApiKeyLookup,
  model: string,
): Effect.fn.Return<UsageLimitMove | undefined, StoreFailure, DatabaseServices> {
  const { rows, ordered, environment, now } = yield* payersOf(
    userId,
    workspaceId,
    provider,
    reach,
    lookup,
    model,
  );

  const limited = rows.find((row) => row.id === limitedSubscriptionId);

  if (isGateway(limited)) return undefined;
  const from = limited === undefined ? PLAN_NAME[provider] : payerNameOf(provider, rows, limited);
  const next = firstPayerRow(ordered, now, limitedSubscriptionId);

  if (next !== undefined) return { from, to: payerNameOf(provider, rows, next) };

  if (keysOf(provider, rows).length > 0) return undefined;

  if (!(yield* keepsApiKey(userId, provider, rows, environment))) return undefined;

  return { from, to: "API key" };
});

export const soonestResetBeside = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  provider: ModelProvider,
  limitedSubscriptionId: string | undefined,
  lookup: ApiKeyLookup,
  model: string,
): Effect.fn.Return<number | undefined, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, workspaceId, undefined, lookup);
  const environment = yield* deploymentEnvironment;
  const now = yield* Clock.currentTimeMillis;
  const plans = keptPlans(userId, provider, environment?.providerKeyEncryptionKeys, rows);

  const resets = plans.flatMap((row) => {
    const resetsAt =
      row.id === limitedSubscriptionId || !planOffers(row, model)
        ? undefined
        : planRoomResetsAt(row, now);

    return resetsAt === undefined ? [] : [resetsAt];
  });

  return resets.length === 0 ? undefined : Math.min(...resets);
});

export interface AfterLimit {
  readonly moved?: UsageLimitMove | undefined;
  readonly resetsBeside?: number | undefined;
}

export const machineRoomAfterLimit = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  place: AgentMachinePlace,
  provider: ModelProvider,
  cutShort: TurnPayer,
  loginResetsAt: number | undefined,
  lookup: ApiKeyLookup,
): Effect.fn.Return<AfterLimit, StoreFailure, DatabaseServices> {
  const onLogin = cutShort.payer === AGENT_PAYER.MAC_SIGN_IN;

  if (onLogin && place.kind === AGENT_PLACE.DEVICE) {
    const now = yield* Clock.currentTimeMillis;
    const resetsAt = loginResetsAt ?? now + Duration.toMillis(MACHINE_LOGIN.UNNAMED_RESET_HOLD);

    yield* recordDeviceLoginLimit(userId, place.deviceId, harnessOfProvider(provider), {
      resetsAt: new Date(resetsAt),
      named: loginResetsAt !== undefined,
    });
  }

  const { loginLimitedUntil, handed, rows, now } = yield* machineOrderOf(
    userId,
    workspaceId,
    place,
    provider,
    lookup,
  );

  const passedOver = onLogin ? undefined : cutShort.subscriptionId;
  const cutShortRow = rows.find((row) => row.id === passedOver);

  const from = onLogin
    ? MACHINE_LOGIN.NAME
    : cutShortRow === undefined
      ? PLAN_NAME[provider]
      : payerNameOf(provider, rows, cutShortRow);

  if (!onLogin && loginLimitedUntil === undefined) {
    return { moved: { from, to: MACHINE_LOGIN.NAME } };
  }

  if (isGateway(cutShortRow)) return {};

  const next = firstPayerRow(handed, now, passedOver);

  if (next !== undefined) return { moved: { from, to: payerNameOf(provider, rows, next) } };

  const resets = [
    onLogin ? undefined : loginLimitedUntil,
    ...handed.flatMap((row) => (row.id === passedOver ? [] : [planRoomResetsAt(row, now)])),
  ].filter((at) => at !== undefined);

  return { resetsBeside: resets.length === 0 ? undefined : Math.min(...resets) };
});

export const keyRingOf = (
  keys: Redacted.Redacted | undefined,
): Effect.Effect<KeyRing, LaunchRefused> => {
  const parsed = parseKeyRing(keys);

  return Result.isFailure(parsed)
    ? Effect.fail(new LaunchRefused({ reason: "no key ring" }))
    : Effect.succeed(parsed.success);
};

export const deploymentKeyRing: Effect.Effect<KeyRing, LaunchRefused, HostedEnvironment> =
  Effect.gen(function* () {
    return yield* keyRingOf((yield* HostedEnvironment).providerKeyEncryptionKeys);
  });

export const subscriptionStanding = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  runtime: NativeRuntime,
  subscriptionId: string | undefined,
): Effect.fn.Return<ProviderKeyRow, StoreFailure | LaunchRefused, DatabaseServices> {
  const kind = HARNESS_SPEC[runtime].plan;

  const rows =
    kind === undefined
      ? []
      : (yield* listProviderKeyRows(userId, workspaceId, kind)).filter(
          (each) => each.provider === SUBSCRIPTION_KIND_PROVIDER[kind],
        );

  const row =
    subscriptionId === undefined ? rows[0] : rows.find((each) => each.id === subscriptionId);

  if (row === undefined) {
    return yield* new LaunchRefused({
      reason: "no subscription",
      planRefusal: PLAN_REFUSAL.NONE,
    });
  }

  const refusal = UNUSABLE_STATUS.get(row.status);

  if (refusal !== undefined) {
    return yield* new LaunchRefused({ reason: `subscription ${row.status}`, planRefusal: refusal });
  }

  const now = yield* Clock.currentTimeMillis;
  const planResetsAt = planRoomResetsAt(row, now);

  if (planResetsAt !== undefined || planStopped(row, now)) {
    const capped = planLimitResetsAt(row, now) === undefined;

    return yield* new LaunchRefused({
      reason: capped ? "plan stopped at its cap" : "plan limit reached",
      planRefusal: PLAN_REFUSAL.LIMIT_REACHED,
      planResetsAt,
      ...(capped ? { planCapped: true } : undefined),
    });
  }

  return row;
});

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

export const planStandsAhead = <E, R>(
  userId: string,
  agent: Pick<Agent, "id" | "deviceId" | "organizationId" | "model"> &
    Partial<Pick<Agent, "kind" | "credentialSource">> &
    SandboxedAgent,
  provider: ModelProvider,
  standing: (subscriptionId: string | undefined) => Effect.Effect<unknown, E | LaunchRefused, R>,
): Effect.Effect<
  void,
  E | StoreFailure | LaunchRefused,
  R | DatabaseServices | HttpClient.HttpClient
> =>
  Effect.gen(function* () {
    const workspaceId = agent.organizationId;

    if (!runsInSandbox(agent)) return;

    const onPreview = yield* previewPayerOf(userId, provider, agent);

    if (onPreview === PREVIEW_PAYER.NOT_CONFIGURED || onPreview === PREVIEW_PAYER.ADMIN_ONLY) {
      return yield* previewRefusal(provider, onPreview);
    }

    if (onPreview === PREVIEW_PAYER.STAND_IN) return;

    if (apiKeyLookupOf(agent) === API_KEY_LOOKUP.WORKSPACE_ONLY) return;

    const recorded = yield* recordedPayer(userId, agent.id);

    if (recorded.payer === AGENT_PAYER.API_KEY) return;
    const lookup = apiKeyLookupOf(agent);

    const roomOrSoonest = (refused: LaunchRefused) =>
      Effect.gen(function* () {
        const { subscriptionId } = recorded;
        const reach = yield* keyReachOf(userId, agent);

        const room = yield* roomAfterLimit(
          userId,
          workspaceId,
          provider,
          reach,
          subscriptionId,
          lookup,
          agent.model,
        );

        if (room) return;

        if (refused.planRefusal !== PLAN_REFUSAL.LIMIT_REACHED) return yield* refused;

        const { plans, now } = yield* payersOf(
          userId,
          workspaceId,
          provider,
          reach,
          lookup,
          agent.model,
        );

        const soonest = planOutOfRoom(plans, now);

        if (soonest === undefined) return yield* refused;

        yield* standing(soonest.id);
      });

    const isRefused = (failure: unknown): failure is LaunchRefused =>
      failure instanceof LaunchRefused;

    const standingOnceRead = (refused: LaunchRefused) =>
      Effect.gen(function* () {
        if (refused.planRefusal !== PLAN_REFUSAL.LIMIT_REACHED) return yield* refused;
        const reach = yield* keyReachOf(userId, agent);

        const { ordered, now } = yield* payersOf(
          userId,
          workspaceId,
          provider,
          reach,
          lookup,
          agent.model,
        );

        if (!(yield* refreshStalePlanUsage(userId, plansToRead(ordered, now)))) {
          return yield* refused;
        }

        yield* standing(recorded.subscriptionId);
      });

    yield* standing(recorded.subscriptionId).pipe(
      Effect.catchIf(isRefused, standingOnceRead),
      Effect.catchIf(isRefused, roomOrSoonest),
    );
  });

export const messageCredentialMissing = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "userId" | "organizationId" | "model"> &
    Partial<Pick<Agent, "kind" | "credentialSource">> &
    SandboxedAgent,
  routing: { readonly payer: AgentPayer | null },
): Effect.fn.Return<ModelProvider | undefined, StoreFailure, DatabaseServices> {
  if (routing.payer !== AGENT_PAYER.API_KEY || !runsInSandbox(agent)) {
    return undefined;
  }

  const provider = yield* providerOfModel(agent.model);

  return (yield* unconnectedProviders(
    agent.userId,
    agent.organizationId,
    undefined,
    apiKeyLookupOf(agent),
  )).has(provider)
    ? provider
    : undefined;
});

export const unconnectedProviders = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  read?: AccountKeyRows,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
): Effect.fn.Return<ReadonlySet<ModelProvider>, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, workspaceId, read, lookup);
  const missing = new Set<ModelProvider>();

  for (const provider of Object.values(MODEL_PROVIDER)) {
    const paid = yield* providerRuntimeChoice(userId, workspaceId, provider, rows, {}).pipe(
      Effect.as(true),
      Effect.catchTags({
        AgentCredentialMissing: () => Effect.succeed(false),
        AgentApiKeyUnreadable: () => Effect.succeed(false),
      }),
    );

    if (!paid) missing.add(provider);
  }

  return missing;
});

const PAYER_KIND = {
  SUBSCRIPTION: "subscription",
  API_KEY: "api_key",
} as const;

export type PayerKind = (typeof PAYER_KIND)[keyof typeof PAYER_KIND];

const payerKindOf = (row: ProviderKeyRow): PayerKind =>
  row.kind === PROVIDER_KEY_KIND.API_KEY ? PAYER_KIND.API_KEY : PAYER_KIND.SUBSCRIPTION;

export interface ProviderPayers {
  readonly kinds: readonly PayerKind[];
  readonly planOffers: (model: string) => boolean;
}

export const providerPayerKinds = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  read?: AccountKeyRows,
): Effect.fn.Return<ReadonlyMap<ModelProvider, ProviderPayers>, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, workspaceId, read);
  const environment = yield* deploymentEnvironment;
  const ring = environment?.providerKeyEncryptionKeys;
  const now = yield* Clock.currentTimeMillis;
  const payers = new Map<ModelProvider, ProviderPayers>();

  for (const provider of Object.values(MODEL_PROVIDER)) {
    const plans = keptPlans(userId, provider, ring, rows);

    const keys = usableKeys(userId, provider, KEY_REACH.CLOUD, ring, rows).filter((row) =>
      hasRoom(row, now),
    );

    const ordered = [...plans, ...keys].toSorted(byPlace).map(payerKindOf);
    const key = yield* keepsApiKey(userId, provider, rows, environment);

    payers.set(provider, {
      kinds: [...new Set([...ordered, ...(key ? [PAYER_KIND.API_KEY] : [])])],
      planOffers: (model) => plans.some((row) => planOffers(row, model)),
    });
  }

  return payers;
});

function payerCredentialOf(provider: ModelProvider, kind: PayerKind): ProviderKeyKind {
  return kind === PAYER_KIND.SUBSCRIPTION
    ? (HARNESS_SPEC[harnessOfProvider(provider)].plan ?? PROVIDER_KEY_KIND.API_KEY)
    : PROVIDER_KEY_KIND.API_KEY;
}

interface PaidModel {
  readonly id: string;
  readonly provider: ModelProvider;
  readonly credentials?: readonly ProviderKeyKind[];
}

function kindsOffering(model: PaidModel, payers: ProviderPayers): readonly PayerKind[] {
  return payers.kinds.filter(
    (kind) => kind !== PAYER_KIND.SUBSCRIPTION || payers.planOffers(model.id),
  );
}

function runsOnCredential(model: PaidModel, kind: PayerKind): boolean {
  return (
    model.credentials === undefined ||
    model.credentials.includes(payerCredentialOf(model.provider, kind))
  );
}

export function modelPayerKinds(
  model: PaidModel,
  payers: ProviderPayers | undefined,
): readonly PayerKind[] {
  if (payers === undefined) return [];

  return kindsOffering(model, payers).filter((kind) => runsOnCredential(model, kind));
}

export const markedRunnable = /* @__PURE__ */ Effect.fnUntraced(function* <Model extends PaidModel>(
  userId: string,
  workspaceId: string,
  offered: readonly Model[],
  rows?: AccountKeyRows,
): Effect.fn.Return<readonly Model[], StoreFailure, DatabaseServices> {
  const payers = yield* providerPayerKinds(userId, workspaceId, rows);

  return offered.flatMap((model) => {
    const paid = payers.get(model.provider);

    if (paid === undefined || paid.kinds.length === 0) {
      return [{ ...model, credentialMissing: true }];
    }

    const paying = kindsOffering(model, paid)[0];

    return paying !== undefined && runsOnCredential(model, paying) ? [model] : [];
  });
});

export const accountFastOffer = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  read?: AccountKeyRows,
): Effect.fn.Return<AccountFastOffer, StoreFailure, DatabaseServices> {
  const rows = yield* keyRowsOf(userId, workspaceId, read);

  const anthropic = rows.find(
    (row) =>
      row.kind === PROVIDER_KEY_KIND.API_KEY && row.provider === PROVIDER_KEY_PROVIDER.ANTHROPIC,
  )?.fastAccess;

  return { anthropic: anthropic ?? undefined };
});
