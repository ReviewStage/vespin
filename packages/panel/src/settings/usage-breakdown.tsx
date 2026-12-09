import type { BillingBreakdownAnswer } from "@repo/features/billing-wire";
import { formatCount } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatMonth } from "@repo/features/time-format";
import { countWords, loadingWords } from "@repo/features/words";
import {
  RepositoryRowMark,
  SETTINGS_ROW_MARK_WIDTH,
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
import { useRepositoryPictures } from "../repository-pictures.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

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

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
  mark: SETTINGS_ROW_MARK_WIDTH,
};

function ranWords(sessions: number, billedMinutes: number): string {
  const counted = countWords(sessions, { one: "session", many: "sessions" }, { grouped: true });

  return `${counted} · ${formatCount(billedMinutes)} min`;
}

function UsageRow({
  mark,
  label,
  detail,
  amountMicroUsd,
}: {
  mark?: React.ReactNode;
  label: string;
  detail: string;
  amountMicroUsd: number;
}): React.JSX.Element {
  return (
    <SettingsRow
      leading={mark}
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

function RepositoriesSection({ answer }: { answer: BillingBreakdownAnswer }): React.JSX.Element {
  const pictures = useRepositoryPictures();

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
              mark={<RepositoryRowMark repository={row.repository} pictures={pictures} />}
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
    return <SettingsRowsSkeleton label={loadingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  return (
    <>
      <RepositoriesSection answer={breakdown.data} />
      <AgentsSection answer={breakdown.data} starterOf={starterOf} />
    </>
  );
}
