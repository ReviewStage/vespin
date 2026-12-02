import type { DatabaseServices } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
import {
  type ChiefOfStaffChoice,
  ensureChiefOfStaff,
  type WorkspaceMembership,
} from "@repo/database/models/chief-of-staff";
import { listAccountProviderKeyRows } from "@repo/database/models/provider-key-store";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { harnessOfProvider } from "@repo/features/harness-spec";
import {
  AGENT_DEFAULT_CHOICE,
  AGENT_FALLBACK_CHOICE,
  MODEL_PROVIDER,
  type ModelChoice,
} from "@repo/features/models-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Duration, Effect, Schedule } from "effect";
import { providerModelOf } from "../providers/model-catalog.js";
import { startingPermissionMode } from "./coder-host/permission-mode.js";

const MAKE_RETRY = {
  TIMES: 3,
  FIRST: Duration.millis(100),
} as const;

const MADE_ON_PROVIDERS: ReadonlySet<string> = new Set([
  MODEL_PROVIDER.ANTHROPIC,
  MODEL_PROVIDER.OPENAI,
]);

function madeOn(
  stored: ModelChoice | undefined,
  connected: ReadonlySet<string>,
  mode: AgentPermissionMode | undefined,
): ChiefOfStaffChoice {
  const provider = stored === undefined ? undefined : providerModelOf(stored.model)?.provider;

  const choice =
    stored !== undefined &&
    provider !== undefined &&
    MADE_ON_PROVIDERS.has(provider) &&
    connected.has(provider)
      ? stored
      : connected.has(MODEL_PROVIDER.OPENAI) && !connected.has(MODEL_PROVIDER.ANTHROPIC)
        ? AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.OPENAI]
        : AGENT_DEFAULT_CHOICE;

  const runtimeProvider = providerModelOf(choice.model)?.provider ?? MODEL_PROVIDER.ANTHROPIC;

  const runtime = harnessOfProvider(runtimeProvider);

  return {
    model: choice.model,
    effort: choice.effort,
    runtime,
    permissionMode: startingPermissionMode(runtime, mode, false),
  };
}

const madeChiefOfStaff = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const preferences = yield* readAccountPreferences(membership.userId);
    const keys = yield* listAccountProviderKeyRows(membership.userId);
    const connected = new Set<string>(keys.map((key) => key.provider));

    return yield* ensureChiefOfStaff(
      membership,
      madeOn(preferences?.agent, connected, preferences?.preferences.agentPermissionMode),
    );
  }).pipe(
    Effect.retry({
      schedule: Schedule.exponential(MAKE_RETRY.FIRST),
      times: MAKE_RETRY.TIMES,
    }),
  );

export function chiefOfStaffEnsured(
  membership: WorkspaceMembership,
): Effect.Effect<void, never, DatabaseServices> {
  return catchAllButInterrupt(Effect.asVoid(madeChiefOfStaff(membership)), (cause) =>
    Effect.logWarning(`Chief of Staff not made: ${causeKind(cause)}`),
  );
}
