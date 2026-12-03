import type { DatabaseServices } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
import {
  type ChiefOfStaffChoice,
  ensureChiefOfStaff,
  hasChiefOfStaff,
  type WorkspaceMembership,
  workspacesWithoutChiefOfStaff,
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
import type { Sandbox } from "@repo/sandbox";
import { Duration, Effect, Option, Schedule } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { providerModelOf } from "../providers/model-catalog.js";
import { introduceMadeManager } from "./coder-host/manager-intro.js";
import { startingPermissionMode } from "./coder-host/permission-mode.js";
import { NativeAgentSessions, routedSessions } from "./coder-host/runtime-sessions.js";
import type { TypedTurn } from "./sessions/agent-sessions.js";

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
): ChiefOfStaffChoice | undefined {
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

  const permissionMode = startingPermissionMode(runtime, mode, false);

  // Note that a default its harness cannot honor short of full access makes no Chief of Staff, rather than one on full access.
  return permissionMode === undefined
    ? undefined
    : { model: choice.model, effort: choice.effort, runtime, permissionMode };
}

const madeChiefOfStaff = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const preferences = yield* readAccountPreferences(membership.userId);

    // Note that nothing is made before setup is behind the member, since one made then could not run its introduction.
    if (
      preferences?.preferences.setupFinished !== true &&
      !(yield* hasChiefOfStaff(membership.userId))
    ) {
      return Option.none<string>();
    }

    const keys = yield* listAccountProviderKeyRows(membership.userId);
    const connected = new Set<string>(keys.map((key) => key.provider));

    const choice = madeOn(
      preferences?.agent,
      connected,
      preferences?.preferences.agentPermissionMode,
    );

    if (choice === undefined) return Option.none<string>();

    return yield* ensureChiefOfStaff(membership, choice);
  }).pipe(
    Effect.retry({
      schedule: Schedule.exponential(MAKE_RETRY.FIRST),
      times: MAKE_RETRY.TIMES,
    }),
  );

export type ChiefOfStaffServices = DatabaseServices | HttpClient.HttpClient | Sandbox;

export function chiefOfStaffEnsured(
  membership: WorkspaceMembership,
): Effect.Effect<void, never, ChiefOfStaffServices> {
  const { userId } = membership;

  return catchAllButInterrupt(
    Effect.flatMap(madeChiefOfStaff(membership), (made) =>
      Option.isNone(made)
        ? Effect.void
        : introduceMadeManager(routedSessions<TypedTurn>(userId), made.value, userId),
    ),
    (cause) => Effect.logWarning(`Chief of Staff not made: ${causeKind(cause)}`),
  );
}

/**
 * The member's Chief of Staff ensured in every workspace they are in that
 * has none yet (`chiefOfStaffEnsured`), one after another; a failure is
 * logged. Note that the workspaces missing one are found in a single read
 * before anything else is, because every client's workspaces read asks
 * this on each poll, and a member with one everywhere is then asked nothing
 * more.
 */
export function chiefsOfStaffEnsured(
  userId: string,
): Effect.Effect<void, never, ChiefOfStaffServices> {
  const ensured = Effect.flatMap(workspacesWithoutChiefOfStaff(userId), (workspaceIds) =>
    Effect.forEach(workspaceIds, (workspaceId) => chiefOfStaffEnsured({ userId, workspaceId }), {
      discard: true,
    }),
  );

  // Note that a runtime holding no agent sessions, as the live socket's, makes none, since one made there could never be introduced; an ask over HTTP makes it.
  return catchAllButInterrupt(
    Effect.flatMap(Effect.serviceOption(NativeAgentSessions), (sessions) =>
      Option.isNone(sessions) ? Effect.void : ensured,
    ),
    (cause) => Effect.logWarning(`Chiefs of Staff not ensured: ${causeKind(cause)}`),
  );
}
