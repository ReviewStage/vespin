/**
 * usage-breakdown.tsx -- Settings › Billing's Usage by repository and Top agents: where the picked month's cloud agent cost went.
 *
 * Both are the ledger's month (`billing.breakdown`), read for the month
 * Usage by day has picked: each repository's agents' sessions, the most
 * costly first, with the sessions of no repository on record (a drive's
 * fill, an agent started on none, or one since deleted or moved to another
 * workspace) last, so the rows
 * sum to the month's total; and the month's most costly agents, each named
 * by its title, repository, and starter. Each row says its sessions and
 * billed minutes beside its amount. An owner or admin reads every member's,
 * and any other member their own alone. Names, repositories, and amounts
 * are a member's own, so session replay masks them.
 */

import type { BillingBreakdownAnswer } from "@repo/features/billing-wire";
import { formatCount } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatMonth } from "@repo/features/time-format";
import { countWords, readingWords } from "@repo/features/words";
import {
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import { billingBreakdownQuery, dollarsOf } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

/** The words the sections say. */
const WORDS = {
  repositoriesCaption: (month: string) =>
    `What each repository's cloud agents cost in ${month}, by the repository each agent was started on.`,
  agentsCaption: (month: string) => `The cloud agents that cost the most in ${month}.`,
  NO_REPOSITORY: "No repository",
  UNTITLED: "Untitled agent",
  NONE: "No usage",
  READING: "usage by repository",
  READ_FAILED: "Usage by repository could not be read.",
} as const;

/** A row while the month is read: its words, what it ran, and its amount. */
const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

/** What a row's sessions ran: how many, and their billed minutes. */
function ranWords(sessions: number, billedMinutes: number): string {
  const counted = countWords(sessions, { one: "session", many: "sessions" }, { grouped: true });

  return `${counted} · ${formatCount(billedMinutes)} min`;
}

/** A row of a breakdown: its name, what it ran, and what it cost, the name and amount masked as a member's own. */
function UsageRow({
  label,
  detail,
  amountMicroUsd,
}: {
  label: string;
  detail: string;
  amountMicroUsd: number;
}): React.JSX.Element {
  return (
    <SettingsRow
      label={<ReplayMask>{label}</ReplayMask>}
      description={<ReplayMask>{detail}</ReplayMask>}
    >
      {() => (
        <SettingsRowValue>
          <ReplayMask>{dollarsOf(amountMicroUsd)}</ReplayMask>
        </SettingsRowValue>
      )}
    </SettingsRow>
  );
}

/** Usage by repository: the month's repositories, the most first, and the sessions of none on record last. */
function RepositoriesSection({ answer }: { answer: BillingBreakdownAnswer }): React.JSX.Element {
  const rows = [...answer.repositories].sort(
    (a, b) =>
      Number(a.repository === null) - Number(b.repository === null) ||
      b.amountMicroUsd - a.amountMicroUsd,
  );

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_REPOSITORIES)}
      caption={WORDS.repositoriesCaption(formatMonth(answer.month))}
    >
      {rows.length === 0 ? (
        <SettingsRow label={WORDS.NONE}>
          {() => <SettingsRowValue>{dollarsOf(0)}</SettingsRowValue>}
        </SettingsRow>
      ) : (
        rows.map((row) => (
          <Fragment key={row.repository ?? "none"}>
            <UsageRow
              label={row.repository ?? WORDS.NO_REPOSITORY}
              detail={ranWords(row.sessions, row.billedMinutes)}
              amountMicroUsd={row.amountMicroUsd}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

/** Top agents: the month's most costly agents, each by its title, its repository, and, to an owner or admin, its starter. */
function AgentsSection({
  answer,
  starterOf,
}: {
  answer: BillingBreakdownAnswer;
  starterOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_AGENTS)}
      caption={WORDS.agentsCaption(formatMonth(answer.month))}
    >
      {answer.agents.length === 0 ? (
        <SettingsRow label={WORDS.NONE}>
          {() => <SettingsRowValue>{dollarsOf(0)}</SettingsRowValue>}
        </SettingsRow>
      ) : (
        answer.agents.map((row) => (
          <Fragment key={row.agentId}>
            <UsageRow
              label={row.title ?? WORDS.UNTITLED}
              detail={[
                row.repository ?? WORDS.NO_REPOSITORY,
                starterOf?.(row.userId),
                ranWords(row.sessions, row.billedMinutes),
              ]
                .filter((part) => part !== undefined)
                .join(" · ")}
              amountMicroUsd={row.amountMicroUsd}
            />
          </Fragment>
        ))
      )}
    </SettingsSection>
  );
}

/**
 * Usage by repository and Top agents over the month Usage by day picked,
 * this one where none is. `starterOf` names an agent's starter to an owner
 * or admin; a member's agents are all their own, so it is left out.
 */
export function UsageBreakdownSections({
  workspaceId,
  month,
  manages,
  starterOf,
}: {
  workspaceId: string;
  month: string | undefined;
  manages: boolean;
  starterOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  const breakdown = useQuery(billingBreakdownQuery(workspaceId, month, manages));

  if (breakdown.data === undefined && breakdown.isError) {
    return (
      <SettingsSection {...settingsSectionHead(SECTION.BILLING_REPOSITORIES)}>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={breakdown.error}
          onRetry={() => void breakdown.refetch()}
        />
      </SettingsSection>
    );
  }

  if (breakdown.data === undefined) {
    return <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  return (
    <>
      <RepositoriesSection answer={breakdown.data} />
      <AgentsSection answer={breakdown.data} starterOf={starterOf} />
    </>
  );
}
