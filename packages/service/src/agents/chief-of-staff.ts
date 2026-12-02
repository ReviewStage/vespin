/**
 * chief-of-staff.ts -- a member's Chief of Staff made as they sign up, join a workspace, or make one.
 *
 * A member's Chief of Staff is made blank in the store
 * (`@repo/database/models/chief-of-staff`), on the member's own default
 * model where it is one of Anthropic's or OpenAI's, and on the app's
 * default otherwise. Note that it is not made through a Start
 * (`startManager`), because a Start refuses a member no credential pays
 * for yet, as one who just signed up, and a blank Manager runs nothing:
 * its payer is chosen at its first turn, as every launch chooses one, so
 * making it costs nothing until its member writes to it.
 *
 * A make hangs off another flow (a sign-up, an accepted invitation, a new
 * workspace) and never fails it: a failure is logged by its kind alone.
 * Every member who stood before there were any was made one by migration
 * (`20261202040817_chief_of_staff_backfill`).
 */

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

/** How a make that failed is tried again: a few times, soon, as the flow it hangs off still answers. */
const MAKE_RETRY = {
  TIMES: 3,
  FIRST: Duration.millis(100),
} as const;

/** The providers whose models a Chief of Staff is made on as its member's default: those every workspace runs. */
const MADE_ON_PROVIDERS: ReadonlySet<string> = new Set([
  MODEL_PROVIDER.ANTHROPIC,
  MODEL_PROVIDER.OPENAI,
]);

/**
 * The choice a member's Chief of Staff is made on: their stored default
 * where every workspace runs its provider and a credential of theirs still
 * pays for it; else OpenAI's own where only OpenAI is connected; else the
 * app's default, as a new account's agent falls back (`agentFallbackChoice`).
 * With its runtime, and their Default permissions as that runtime takes
 * them, as any Start of theirs starts on (`startingPermissionMode`).
 */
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

/**
 * The member's Chief of Staff in the workspace made where they have none:
 * whether this made it. Note that the member's defaults are read with the
 * make and tried again with it, a few times, because the flow it hangs off
 * has already committed and nothing makes it later, and a guess in their
 * place could start it on a harness no credential of theirs runs.
 */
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

/**
 * The member's Chief of Staff in the workspace made where they have none,
 * as a flow they just went through asks (a sign-up, an accepted
 * invitation, a new workspace); a failure is logged, never failing that
 * flow.
 */
export function chiefOfStaffEnsured(
  membership: WorkspaceMembership,
): Effect.Effect<void, never, DatabaseServices> {
  return catchAllButInterrupt(Effect.asVoid(madeChiefOfStaff(membership)), (cause) =>
    Effect.logWarning(`Chief of Staff not made: ${causeKind(cause)}`),
  );
}
