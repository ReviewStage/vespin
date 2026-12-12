import type { DatabaseServices } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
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
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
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
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelProvider,
} from "@repo/features/models-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { APP_SETTING_SCHEMA, WORKING_STYLE, WORKING_STYLE_LABEL } from "@repo/settings";
import { Clock, Duration, Effect, Option, Result, Schedule } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { providerModelOf } from "../providers/model-catalog.js";
import { unconnectedProviders } from "./coder-host/agent-runtime-choice.js";
import { introduceMadeManager } from "./coder-host/manager-intro.js";
import { startingPermissionMode } from "./coder-host/permission-mode.js";
import { NativeAgentSessions, routedSessions } from "./coder-host/runtime-sessions.js";
import type { TypedTurn } from "./sessions/agent-sessions.js";

const MAKE_RETRY = {
  TIMES: 3,
  FIRST: Duration.millis(100),
} as const;

const WORKING_STYLE_KEY = APP_SETTING_SCHEMA.workingStyle.field;

const CHECK_IN_INTRO_LINES = [
  "It's your weekday check-in.",
  `Look over your tasks and agents (\`${AGENT_TOOL.LIST_TASKS}\`, \`${AGENT_TOOL.LIST_AGENTS}\`): what finished, what is stuck or failed, and what waits on the person you serve.`,
  "Message them in your chat only when something changed since your last check-in or needs their call. When nothing did, send nothing.",
] as const;

const CHECK_IN_RANK_LINE = `Then, if their open asks changed since your last ranking, rank their Inbox: read them with \`${AGENT_TOOL.LIST_OPEN_ASKS}\` and pass the whole order with \`${AGENT_TOOL.RANK_INBOX}\`.`;

const CHECK_IN_LEARNING_LINES = [
  `Review their working style (\`${AGENT_TOOL.SETTINGS}({ action: "get", key: "${WORKING_STYLE_KEY}" })\`) against answered Approve asks and merged or reverted pull requests from the last two weeks (using your existing tools, such as \`${AGENT_TOOL.LIST_THREADS}\`, \`${AGENT_TOOL.SEARCH_CHAT}\`, and \`${AGENT_TOOL.LIST_TASKS}\`):`,
  `- Tighten on your own: if a pull request that merged on green was reverted, or the member asked for a fix to something that merged on green, step back one level immediately with \`${AGENT_TOOL.SETTINGS}({ action: "set", key: "${WORKING_STYLE_KEY}", value: ... })\` (\`${WORKING_STYLE.AUTONOMOUS}\` → \`${WORKING_STYLE.BALANCED}\`, or \`${WORKING_STYLE.BALANCED}\` → \`${WORKING_STYLE.CHECK_WITH_ME}\`; it applies at once with an Undo card) and say so in one line.`,
  `- Loosen by confirm card: at ${WORKING_STYLE_LABEL[WORKING_STYLE.CHECK_WITH_ME]} after the last 6 invisible pull requests were approved without changes, offer one confirm card to move to ${WORKING_STYLE_LABEL[WORKING_STYLE.BALANCED]} (\`value: "${WORKING_STYLE.BALANCED}"\`, "merge those on green from now on?"); at ${WORKING_STYLE_LABEL[WORKING_STYLE.BALANCED]} after 6 small visible fixes were approved without changes, offer one confirm card to move to ${WORKING_STYLE_LABEL[WORKING_STYLE.AUTONOMOUS]} (\`value: "${WORKING_STYLE.AUTONOMOUS}"\`). Offer each step once; if dismissed, wait 30 days before offering again (track with \`${AGENT_TOOL.SEARCH_MEMORY}\` and \`${AGENT_TOOL.SAVE_MEMORY}\`).`,
] as const;

const CHECK_IN = {
  NAME: "Weekday check-in",
  CRON: SCHEDULE_PRESET.WEEKDAYS,
  FALLBACK_ZONE: "UTC",
  PROMPT: [...CHECK_IN_INTRO_LINES, CHECK_IN_RANK_LINE, ...CHECK_IN_LEARNING_LINES].join("\n"),
} as const;

const PREVIOUS_CHECK_IN_PROMPTS: ReadonlySet<string> = new Set([
  CHECK_IN_INTRO_LINES.join("\n"),
  [...CHECK_IN_INTRO_LINES, CHECK_IN_RANK_LINE].join("\n"),
]);

export function resolvedChiefOfStaffCheckInPrompt(
  automation: Pick<Automation, "name" | "action">,
  target: Pick<Agent, "managerRole">,
): string {
  if (
    target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF &&
    automation.name === CHECK_IN.NAME &&
    PREVIOUS_CHECK_IN_PROMPTS.has(automation.action.prompt.trim())
  ) {
    return CHECK_IN.PROMPT;
  }

  return automation.action.prompt;
}

function madeOn(
  stored: ModelChoice | undefined,
  connected: ReadonlySet<string>,
  mode: AgentPermissionMode | undefined,
): ChiefOfStaffChoice | undefined {
  const provider = stored === undefined ? undefined : providerModelOf(stored.model)?.provider;

  const choice =
    stored !== undefined && provider !== undefined && connected.has(provider)
      ? stored
      : connectedDefaultChoice((each: ModelProvider) => connected.has(each));

  const runtimeProvider = providerModelOf(choice.model)?.provider ?? MODEL_PROVIDER.ANTHROPIC;

  const runtime = harnessOfProvider(runtimeProvider);

  const permissionMode = startingPermissionMode(runtime, mode, false);

  return permissionMode === undefined
    ? undefined
    : { model: choice.model, effort: choice.effort, runtime, permissionMode };
}

const madeChiefOfStaff = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const preferences = yield* readAccountPreferences(membership.userId);

    if (
      preferences?.preferences.setupFinished !== true &&
      !(yield* hasChiefOfStaff(membership.userId))
    ) {
      return Option.none<string>();
    }

    const keys = yield* listAccountProviderKeyRows(membership.userId);
    const unconnected = yield* unconnectedProviders(membership.userId, keys);

    const connected = new Set<string>(
      Object.values(MODEL_PROVIDER).filter((provider) => !unconnected.has(provider)),
    );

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

const checkInZone = (userId: string, now: Date) =>
  Effect.map(readAccountTimeZone(userId), (stored) =>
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

  const made = yield* createAutomationCommitted(userId, {
    organizationId: workspaceId,
    repositories: [],
    name: CHECK_IN.NAME,
    trigger,
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: CHECK_IN.PROMPT },
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: Result.getOrNull(readSchedule(trigger, now)),
    webhookSecretHash: null,
    scope: AUTOMATION_SCOPE.PERSONAL,
    targetKind: AUTOMATION_TARGET.SAME_AGENT,
    targetAgentId: agentId,
    slackDelivery: false,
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
        updateAutomationCommitted(userId, automation.id, { enabled: false, nextRunAt: null }),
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
            ),
            introduceMadeManager(routedSessions<TypedTurn>(userId), made.value, userId),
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
