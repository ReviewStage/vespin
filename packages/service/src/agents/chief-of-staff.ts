import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readMemberPreferences } from "@repo/database/models/account-store";
import { readAccountTimeZone } from "@repo/database/models/account-time-zone";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type Automation,
  createAutomationCommitted,
  updateAutomationCommitted,
} from "@repo/database/models/automation-store";
import {
  type ChiefOfStaffChoice,
  ensureChiefOfStaff,
  hasChiefOfStaff,
  type WorkspaceMembership,
  workspacesWithoutChiefOfStaff,
} from "@repo/database/models/chief-of-staff";
import { listAccountProviderKeyRows } from "@repo/database/models/provider-key-store";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { readSchedule, SCHEDULE_PRESET } from "@repo/features/automation-schedule";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { harnessOfProvider } from "@repo/features/harness-spec";
import {
  connectedDefaultChoice,
  defaultChoiceIn,
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelProvider,
} from "@repo/features/models-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, Duration, Effect, Option, Result, Schedule } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { currentChoiceOf, type OfferedModel, providerModelOf } from "../providers/model-catalog.js";
import { SUPPORTED_MODELS } from "../providers/supported-models.js";
import {
  CHECK_IN_LEARNING_LINES,
  CHECK_IN_NAME,
  CHECK_IN_PRESET,
  CHECK_IN_RANK_LINE,
  isChiefOfStaffCheckIn,
} from "./chief-of-staff-check-in.js";
import { chiefOfStaffRoundArmed } from "./chief-of-staff-round-clock.js";
import { markedRunnable, unconnectedProviders } from "./coder-host/agent-runtime-choice.js";
import { introduceMadeManager } from "./coder-host/manager-intro.js";
import { NativeAgentSessions, routedSessions } from "./coder-host/runtime-sessions.js";

const MAKE_RETRY = {
  TIMES: 3,
  FIRST: Duration.millis(100),
} as const;

const CHECK_IN_INTRO_LINES = [
  "It's your weekday check-in.",
  `Look over your tasks and agents (\`${AGENT_TOOL.LIST_TASKS}\`, \`${AGENT_TOOL.LIST_AGENTS}\`): what finished, what is stuck or failed, and what waits on the person you serve.`,
  "Message them in your chat only when something changed since your last check-in or needs their call. When nothing did, send nothing.",
] as const;

const CHECK_IN = {
  NAME: CHECK_IN_NAME,
  CRON: SCHEDULE_PRESET.WEEKDAYS,
  FALLBACK_ZONE: "UTC",
  PROMPT: [...CHECK_IN_INTRO_LINES, ...CHECK_IN_LEARNING_LINES].join("\n"),
} as const;

const PREVIOUS_CHECK_IN_PROMPTS: ReadonlySet<string> = new Set([
  CHECK_IN_INTRO_LINES.join("\n"),
  [...CHECK_IN_INTRO_LINES, CHECK_IN_RANK_LINE].join("\n"),
  [...CHECK_IN_INTRO_LINES, CHECK_IN_RANK_LINE, ...CHECK_IN_LEARNING_LINES].join("\n"),
]);

export function resolvedChiefOfStaffCheckInPrompt(
  automation: Pick<Automation, "preset" | "action">,
  target: Pick<Agent, "managerRole">,
): string {
  if (
    isChiefOfStaffCheckIn(automation, target) &&
    PREVIOUS_CHECK_IN_PROMPTS.has(automation.action.prompt.trim())
  ) {
    return CHECK_IN.PROMPT;
  }

  return automation.action.prompt;
}

function madeOn(
  saved: ModelChoice | undefined,
  connected: ReadonlySet<string>,
  offered: readonly OfferedModel[],
): ChiefOfStaffChoice {
  const stored = saved === undefined ? undefined : currentChoiceOf(SUPPORTED_MODELS, saved);
  const provider = stored === undefined ? undefined : providerModelOf(stored.model)?.provider;

  const choice = defaultChoiceIn(
    offered,
    stored !== undefined && provider !== undefined && connected.has(provider)
      ? stored
      : connectedDefaultChoice((each: ModelProvider) => connected.has(each)),
  );

  const runtimeProvider = providerModelOf(choice.model)?.provider ?? MODEL_PROVIDER.ANTHROPIC;

  const runtime = harnessOfProvider(runtimeProvider);

  return {
    model: choice.model,
    effort: choice.effort,
    runtime,
    permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
  };
}

const madeChiefOfStaff = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const preferences = yield* readMemberPreferences(
      yield* memberDb(membership.userId),
      membership.workspaceId,
    );

    if (
      preferences?.preferences.setupFinished !== true &&
      !(yield* hasChiefOfStaff(membership.userId))
    ) {
      return Option.none<string>();
    }

    const keys = yield* listAccountProviderKeyRows(membership.userId, membership.workspaceId);

    const unconnected = yield* unconnectedProviders(
      membership.userId,
      membership.workspaceId,
      keys,
    );

    const connected = new Set<string>(
      Object.values(MODEL_PROVIDER).filter((provider) => !unconnected.has(provider)),
    );

    const offered = yield* markedRunnable(
      membership.userId,
      membership.workspaceId,
      SUPPORTED_MODELS,
      keys,
    );

    return yield* ensureChiefOfStaff(membership, madeOn(preferences?.agent, connected, offered));
  }).pipe(
    Effect.retry({
      schedule: Schedule.exponential(MAKE_RETRY.FIRST),
      times: MAKE_RETRY.TIMES,
    }),
  );

const checkInZone = (userId: string, now: Date) =>
  Effect.map(Effect.flatMap(memberDb(userId), readAccountTimeZone), (stored) =>
    Option.match(stored, {
      onNone: () => CHECK_IN.FALLBACK_ZONE,
      onSome: (timezone) =>
        Result.isSuccess(readSchedule({ cron: CHECK_IN.CRON, timezone }, now))
          ? timezone
          : CHECK_IN.FALLBACK_ZONE,
    }),
  );

const checkInMade = /* @__PURE__ */ Effect.fnUntraced(function* (
  membership: WorkspaceMembership,
  agentId: string,
) {
  const { userId, workspaceId } = membership;
  const now = new Date(yield* Clock.currentTimeMillis);
  const timezone = yield* checkInZone(userId, now);
  const trigger = { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: CHECK_IN.CRON, timezone };

  const db = yield* memberDb(userId);

  const made = yield* createAutomationCommitted(db, {
    organizationId: workspaceId,
    repositories: [],
    name: CHECK_IN.NAME,
    trigger,
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: CHECK_IN.PROMPT },
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: Result.getOrNull(readSchedule(trigger, now)),
    webhookSecretHash: null,
    scope: AUTOMATION_SCOPE.PERSONAL,
    target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId },
    preset: CHECK_IN_PRESET,
  });

  if (Option.isNone(made)) return;
  const { automation } = made.value;
  const cadence = yield* AutomationCadence;

  yield* cadence.keep(automation).pipe(
    Effect.retry({ schedule: Schedule.exponential(MAKE_RETRY.FIRST), times: MAKE_RETRY.TIMES }),
    Effect.catch((failure) =>
      Effect.andThen(
        Effect.logWarning(
          `Chief of Staff's check-in paused, its schedule not kept: ${failure.code ?? "unreachable"}`,
        ),
        updateAutomationCommitted(db, automation.id, { enabled: false, nextRunAt: null }),
      ),
    ),
  );
});

export type ChiefOfStaffServices = DatabaseServices | HttpClient.HttpClient | SandboxRegistry;

export function chiefOfStaffEnsured(
  membership: WorkspaceMembership,
): Effect.Effect<void, never, ChiefOfStaffServices> {
  const { userId } = membership;

  return catchAllButInterrupt(
    Effect.flatMap(madeChiefOfStaff(membership), (made) =>
      Option.isNone(made)
        ? Effect.void
        : Effect.andThen(
            catchAllButInterrupt(checkInMade(membership, made.value), (cause) =>
              Effect.logWarning(`Chief of Staff's check-in not made: ${causeKind(cause)}`),
            ).pipe(Effect.andThen(chiefOfStaffRoundArmed(userId, made.value))),
            introduceMadeManager(routedSessions(userId), made.value, userId),
          ),
    ),
    (cause) => Effect.logWarning(`Chief of Staff not made: ${causeKind(cause)}`),
  );
}

export function chiefsOfStaffEnsured(
  userId: string,
): Effect.Effect<void, never, ChiefOfStaffServices> {
  const ensured = Effect.flatMap(workspacesWithoutChiefOfStaff(userId), (workspaceIds) =>
    Effect.forEach(workspaceIds, (workspaceId) => chiefOfStaffEnsured({ userId, workspaceId }), {
      discard: true,
    }),
  );

  return catchAllButInterrupt(
    Effect.flatMap(Effect.serviceOption(NativeAgentSessions), (sessions) =>
      Option.isNone(sessions) ? Effect.void : ensured,
    ),
    (cause) => Effect.logWarning(`Chiefs of Staff not ensured: ${causeKind(cause)}`),
  );
}
