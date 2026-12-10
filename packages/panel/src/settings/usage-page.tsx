import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { useHeld, workspaceMembersQuery, workspaceMembersRetryMutation } from "../live-reads.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { UsageActivitySection } from "./usage-activity.js";
import { UsageOverview, UsageOverviewSkeleton } from "./usage-overview.js";
import { defaultUsageRange, UsageRangePicker, usageToday } from "./usage-range.js";
import { UsageTokenBreakdown, UsageTokenBreakdownSkeleton } from "./usage-token-breakdown.js";

const WORDS = {
  READING: "usage",
  FORMER: "Former member",
  MEMBERS_READ_FAILED: "Members could not be read, so usage by member is left out.",
  TOKENS_READ_FAILED: "Tokens could not be read.",
} as const;

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

function TokenSections({
  workspaceId,
  workspaceStep,
  manages,
  nameOf,
}: {
  workspaceId: string;
  workspaceStep: string;
  manages: boolean;
  nameOf: ((userId: string) => string) | undefined;
}): React.JSX.Element {
  const [today] = useState(usageToday);
  const [range, setRange] = useState(() => defaultUsageRange(today));
  const tokens = useQuery(billingTokensQuery(workspaceId, range, manages));

  if (tokens.data === undefined) {
    return (
      <>
        {tokens.isError ? (
          <SettingsSection
            {...settingsSectionHead(SECTION.USAGE_OVERVIEW)}
            action={<UsageRangePicker range={range} today={today} onRange={setRange} />}
          >
            <ReadFailed
              line={WORDS.TOKENS_READ_FAILED}
              surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
              error={tokens.error}
              onRetry={() => void tokens.refetch()}
            />
          </SettingsSection>
        ) : (
          <>
            <UsageOverviewSkeleton range={range} today={today} onRange={setRange} />
            <UsageTokenBreakdownSkeleton />
          </>
        )}
        <UsageActivitySection workspaceId={workspaceId} manages={manages} />
      </>
    );
  }

  return (
    <>
      <UsageOverview
        workspaceId={workspaceId}
        range={range}
        today={today}
        answer={tokens.data}
        manages={manages}
        onRange={setRange}
      />
      <UsageTokenBreakdown
        workspaceId={workspaceId}
        workspaceStep={workspaceStep}
        range={range}
        manages={manages}
        answer={tokens.data}
        nameOf={nameOf}
      />
      <UsageActivitySection workspaceId={workspaceId} manages={manages} />
    </>
  );
}

function UsageSections({ workspace }: { workspace: Workspace }): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const members = useHeld(workspaceMembersQuery(manages ? workspace.id : undefined));
  const { mutate: readMembersAgain } = useMutation(workspaceMembersRetryMutation());
  const rows = heldValue(members);
  const failed = manages && rows === undefined && members.standing === HELD_STANDING.NEVER_FAILED;

  if (manages && rows === undefined && !failed) {
    return <SettingsRowsSkeleton label={loadingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  const byId = new Map((rows?.members ?? []).map((each) => [each.userId, each.name]));

  const nameOf =
    manages && !failed ? (userId: string) => byId.get(userId) ?? WORDS.FORMER : undefined;

  return (
    <>
      {failed ? (
        <SettingsSection>
          <ReadFailed
            line={WORDS.MEMBERS_READ_FAILED}
            surface={FAILURE_SURFACE.WORKSPACE_MEMBERS_READ}
            error={members}
            onRetry={() => readMembersAgain({ workspaceId: workspace.id })}
          />
        </SettingsSection>
      ) : null}
      <TokenSections
        workspaceId={workspace.id}
        workspaceStep={workspace.slug ?? workspace.id}
        manages={manages}
        nameOf={nameOf}
      />
    </>
  );
}

export function useUsagePreload(workspace: Workspace | undefined): (() => void) | undefined {
  const client = useQueryClient();

  if (workspace === undefined) return undefined;
  const manages = managesWorkspace(workspace);

  return () => {
    const range = defaultUsageRange(usageToday());
    void client.prefetchQuery(billingTokensQuery(workspace.id, range, manages));
    void client.prefetchQuery(billingActivityQuery(workspace.id, undefined, manages));
  };
}

export function UsagePage({ workspace }: { workspace: Workspace }): React.JSX.Element {
  return <UsageSections key={workspace.id} workspace={workspace} />;
}
