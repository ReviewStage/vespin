import { AGENT_FAILURE, type AgentFailure } from "@repo/features/agent-wire";
import { retiredTitle } from "../chrome/notes.js";
import type { BreakdownRow, BreakdownSeries } from "./breakdown-chart.js";

const AGENT_FAILURE_LABEL = {
  [AGENT_FAILURE.MODEL]: "Model call",
  [AGENT_FAILURE.SANDBOX]: "Sandbox or checkout",
  [AGENT_FAILURE.GITHUB]: "GitHub",
  [AGENT_FAILURE.ABANDONED]: "Abandoned by the sweep",
  [AGENT_FAILURE.PROVIDER_KEY]: "Account's own API key",
  [AGENT_FAILURE.MACHINE_SIGN_IN]: "Machine not signed in",
  [AGENT_FAILURE.NOT_STARTED]: "Never started",
  [AGENT_FAILURE.FAST_ON_OWN_KEY]: "Fast on own key",
  [AGENT_FAILURE.FAST_NOT_ENABLED]: "Fast not enabled",
  [AGENT_FAILURE.CONTEXT_OVERFLOW]: "Context too long",
  [AGENT_FAILURE.SESSION_ENDED]: "Session ended",
  [AGENT_FAILURE.RUNNER_LOST]: "Runner lost",
  [AGENT_FAILURE.NO_PROGRESS]: "No progress",
  [AGENT_FAILURE.LINE_UNTAKEN]: "Never picked up",
  [AGENT_FAILURE.PLAN_LIMIT]: "Plan limit, never relaunched",
  [AGENT_FAILURE.REFUSAL]: "Model refused",
  [AGENT_FAILURE.CONNECTION_LOST]: "Provider connection lost, never back",
  [AGENT_FAILURE.PLAN_MISSING]: "No plan",
  [AGENT_FAILURE.PLAN_SIGNED_OUT]: "Plan signed out",
  [AGENT_FAILURE.PLAN_UNREADABLE]: "Plan unreadable",
  [AGENT_FAILURE.PLAN_UNREACHABLE]: "Plan's provider unreachable",
  [AGENT_FAILURE.PLAN_INELIGIBLE]: "Plan ineligible",
  [AGENT_FAILURE.MODEL_NOT_IN_PLAN]: "Model not in plan",
  [AGENT_FAILURE.CREDENTIAL_MISSING]: "No credential for the provider",
  [AGENT_FAILURE.MACHINE_REMOVED]: "Machine removed",
  [AGENT_FAILURE.MACHINE_AWAY]: "Machine offline",
  [AGENT_FAILURE.NOT_REACHED_HERE]: "Not reachable from here",
  [AGENT_FAILURE.MODES_UNSUPPORTED]: "Machine lacks permission modes",
  [AGENT_FAILURE.MODE_REFUSED]: "Permission mode refused",
  [AGENT_FAILURE.HARNESS_MISSING]: "Machine lacks the harness",
  [AGENT_FAILURE.DISK_FULL]: "Disk full",
  [AGENT_FAILURE.OTHER]: "Other",
} as const satisfies Record<AgentFailure, string>;

const RETIRED_AGENT_FAILURES: readonly AgentFailure[] = [AGENT_FAILURE.FAST_ON_OWN_KEY];

export const AGENT_FAILURES_SERIES: readonly BreakdownSeries[] = [
  { key: "count", label: "Failed runs", color: "var(--ui-color-danger)" },
];

export function retiredLast<Row>(
  rows: readonly Row[],
  retired: (row: Row) => boolean,
  toBreakdown: (row: Row) => BreakdownRow,
): BreakdownRow[] {
  const live = rows.flatMap((row) => (retired(row) ? [] : [toBreakdown(row)]));

  const old = rows.flatMap((row) => {
    if (!retired(row)) return [];

    const breakdown = toBreakdown(row);

    return [{ ...breakdown, label: retiredTitle(breakdown.label) }];
  });

  return [...live, ...old];
}

export function agentFailureRows(
  failures: readonly { failure: AgentFailure; count: number }[],
): BreakdownRow[] {
  return retiredLast(
    failures,
    (row) => RETIRED_AGENT_FAILURES.includes(row.failure),
    (row) => ({ label: AGENT_FAILURE_LABEL[row.failure], counts: { count: row.count } }),
  );
}
