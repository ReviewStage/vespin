import {
  BILLING_USAGE_KIND,
  type BillingDailyUsageAnswer,
  type BillingStatusAnswer,
} from "@repo/features/billing-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatMonth } from "@repo/features/time-format";
import { readingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace, WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  BUTTON_VARIANT,
  Button,
  SETTINGS_ROW_LEAD,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import {
  ACTOR_KIND,
  type Actor,
  APP_ACTOR,
  memberActor,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import { dollarsOf, useBillingUsage, useHeldBilling } from "../billing.js";
import { refusedShown } from "../failure-report.js";
import { workspaceBillingRetryMutation, workspaceMembersQuery } from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { UsageActivitySections } from "./usage-activity.js";
import { UsageBreakdownSections } from "./usage-breakdown.js";
import { UsageByDaySection, UsageByDaySkeleton } from "./usage-by-day.js";
import { UsageTokensSections } from "./usage-tokens.js";

const WORDS = {
  USAGE_CAPTION: "This month in UTC; usage past the included amount is billed at month's end.",
  INCLUDED_LEFT: "Included usage left",
  OWED: "Owed past included usage",
  READING: "billing",
  READ_FAILED: "Billing could not be read.",
  STATUS: "Card",
  SET_UP: "Set up billing",
  SETTING_UP: "Opening",
  MANAGE: "Manage billing",
  MANAGING: "Opening",
  NOT_SET_UP: "Not set up",
  NOT_SET_UP_LINE: "Add one to pay for usage past the included amount.",
  BLOCKED: "Blocked by a failed payment",
  BLOCKED_LINE:
    "An invoice could not be collected, so new cloud agents are held until it is paid. Update the card from Manage billing.",
  membersCaption: (month: string) => `What each member's cloud agents cost in ${month}.`,
  MEMBERS_READING: "usage by member",
  MEMBERS_NONE: "No usage",
  DRIVE: "Workspace drive",
  FORMER: "Former member",
  ownCaption: (month: string) =>
    `What your cloud agents cost the workspace in ${month}. Its owners and admins see every member's.`,
  OWN_READING: "your usage",
  OWN_CLOUD_AGENTS: "Cloud agents",
  DAILY_READ_FAILED: "Usage by day could not be read.",
  YOU: "You",
} as const;

const USAGE_KIND_WORDS = new Map<string, string>([
  [BILLING_USAGE_KIND.SANDBOX_SESSION, "Cloud agents"],
]);

const SETUP_POLL_MS = 5_000;

const SETUP_POLL_LIMIT_MS = 120_000;

function usageTotal(status: BillingStatusAnswer): number {
  return status.usage.reduce((sum, each) => sum + each.amountMicroUsd, 0);
}

const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
};

const MEMBER_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  mark: actorMarkWidth(ACTOR_SIZE.ROW),
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

const OWN_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

interface MemberTotal {
  readonly userId: string | null;
  readonly amountMicroUsd: number;
}

function memberTotals(days: BillingDailyUsageAnswer["days"]): readonly MemberTotal[] {
  const totals = new Map<string | null, number>();

  for (const row of days)
    totals.set(row.userId, (totals.get(row.userId) ?? 0) + row.amountMicroUsd);

  return [...totals.entries()].map(([userId, amountMicroUsd]) => ({ userId, amountMicroUsd }));
}

interface UsageFace {
  readonly actor: Actor;
  readonly name: React.ReactNode;
}

function usageActor(
  userId: string | null,
  member: WorkspaceMember | undefined,
  readerId: string | undefined,
): UsageFace {
  if (userId === null) return { actor: APP_ACTOR, name: WORDS.DRIVE };

  if (member === undefined) {
    return {
      actor: { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.FORMER, userId },
      name: WORDS.FORMER,
    };
  }

  return {
    actor: memberActor(member, readerId),
    name: <PersonName name={member.name} you={member.userId === readerId} />,
  };
}

function usageName(userId: string | null, member: WorkspaceMember | undefined): string {
  if (userId === null) return WORDS.DRIVE;

  return member === undefined ? WORDS.FORMER : member.name;
}

function MemberUsageSection({
  month,
  totals,
  byId,
  readerId,
}: {
  month: string;
  totals: readonly MemberTotal[];
  byId: ReadonlyMap<string, WorkspaceMember>;
  readerId: string | undefined;
}): React.JSX.Element {
  const rows = [...totals].sort(
    (a, b) =>
      Number(a.userId === null) - Number(b.userId === null) || b.amountMicroUsd - a.amountMicroUsd,
  );

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_MEMBERS)}
      caption={WORDS.membersCaption(formatMonth(month))}
    >
      {rows.length === 0 ? (
        <SettingsRow label={WORDS.MEMBERS_NONE}>
          {() => <SettingsRowValue>{dollarsOf(0)}</SettingsRowValue>}
        </SettingsRow>
      ) : (
        rows.map((row) => {
          const { actor, name } = usageActor(
            row.userId,
            row.userId === null ? undefined : byId.get(row.userId),
            readerId,
          );

          return (
            <Fragment key={row.userId ?? "drive"}>
              <SettingsRow
                lead={SETTINGS_ROW_LEAD.FACE}
                leading={
                  <ReplayMask>
                    <ActorMark actor={actor} size={ACTOR_SIZE.ROW} />
                  </ReplayMask>
                }
                label={name}
              >
                {() => (
                  <SettingsRowValue>
                    <ReplayMask>{dollarsOf(row.amountMicroUsd)}</ReplayMask>
                  </SettingsRowValue>
                )}
              </SettingsRow>
            </Fragment>
          );
        })
      )}
    </SettingsSection>
  );
}

function OwnUsageSection({ month, total }: { month: string; total: number }): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.BILLING_OWN)}
      caption={WORDS.ownCaption(formatMonth(month))}
    >
      <SettingsRow label={WORDS.OWN_CLOUD_AGENTS}>
        {() => (
          <SettingsRowValue>
            <ReplayMask>{dollarsOf(total)}</ReplayMask>
          </SettingsRowValue>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}

function UsageMonthSections({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string | undefined;
}): React.JSX.Element {
  const manages = managesWorkspace(workspace);
  const [month, setMonth] = useState<string | undefined>(undefined);
  const daily = useBillingUsage(workspace.id, month, manages);
  const members = useQuery({ ...workspaceMembersQuery(workspace.id), enabled: manages });

  if (daily.usage === undefined && daily.failed) {
    return (
      <SettingsSection {...settingsSectionHead(SECTION.BILLING_DAILY)}>
        <ReadFailed
          line={WORDS.DAILY_READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={daily.error}
          onRetry={daily.retry}
        />
      </SettingsSection>
    );
  }

  if (daily.usage === undefined || (manages && members.data === undefined && !members.isError)) {
    return (
      <>
        <UsageByDaySkeleton />
        <SettingsRowsSkeleton
          label={readingWords(manages ? WORDS.MEMBERS_READING : WORDS.OWN_READING)}
          rows={[manages ? MEMBER_ROW_SKELETON : OWN_ROW_SKELETON]}
        />
      </>
    );
  }

  const answer = daily.usage;
  const days = manages ? answer.days : answer.days.filter((row) => row.userId === readerId);
  const byId = new Map((members.data?.members ?? []).map((each) => [each.userId, each]));
  const totals = memberTotals(days);

  return (
    <>
      <UsageByDaySection
        answer={answer}
        days={days}
        nameOf={(userId) =>
          manages ? usageName(userId, userId === null ? undefined : byId.get(userId)) : WORDS.YOU
        }
        onMonth={setMonth}
      />
      {manages ? (
        <MemberUsageSection month={answer.month} totals={totals} byId={byId} readerId={readerId} />
      ) : (
        <OwnUsageSection
          month={answer.month}
          total={totals.reduce((sum, each) => sum + each.amountMicroUsd, 0)}
        />
      )}
      <UsageBreakdownSections
        workspaceId={workspace.id}
        month={answer.month}
        manages={manages}
        starterOf={manages ? (userId) => usageName(userId, byId.get(userId)) : undefined}
      />
      <UsageTokensSections
        workspaceId={workspace.id}
        month={answer.month}
        manages={manages}
        nameOf={manages ? (userId) => usageName(userId, byId.get(userId)) : undefined}
      />
      <UsageActivitySections
        workspaceId={workspace.id}
        month={answer.month}
        manages={manages}
        nameOf={manages ? (userId) => usageName(userId, byId.get(userId)) : undefined}
      />
    </>
  );
}

function UsageSection({ status }: { status: BillingStatusAnswer }): React.JSX.Element {
  const left = Math.max(0, status.includedMicroUsd - usageTotal(status));

  return (
    <SettingsSection {...settingsSectionHead(SECTION.BILLING_USAGE)} caption={WORDS.USAGE_CAPTION}>
      {status.usage.length === 0 ? (
        <SettingsRow label={USAGE_KIND_WORDS.get(BILLING_USAGE_KIND.SANDBOX_SESSION)}>
          {() => <SettingsRowValue>{dollarsOf(0)}</SettingsRowValue>}
        </SettingsRow>
      ) : (
        status.usage.map((each) => (
          <Fragment key={each.kind}>
            <SettingsRow label={USAGE_KIND_WORDS.get(each.kind) ?? each.kind}>
              {() => <SettingsRowValue>{dollarsOf(each.amountMicroUsd)}</SettingsRowValue>}
            </SettingsRow>
          </Fragment>
        ))
      )}
      <SettingsRow label={WORDS.INCLUDED_LEFT}>
        {() => (
          <SettingsRowValue>
            {dollarsOf(left)} of {dollarsOf(status.includedMicroUsd)}
          </SettingsRowValue>
        )}
      </SettingsRow>
      <SettingsRow label={WORDS.OWED}>
        {() => <SettingsRowValue>{dollarsOf(status.owedMicroUsd)}</SettingsRowValue>}
      </SettingsRow>
    </SettingsSection>
  );
}

function StatusSection({
  workspace,
  status,
  onSetupOpened,
}: {
  workspace: Workspace;
  status: BillingStatusAnswer;
  onSetupOpened: () => void;
}): React.JSX.Element {
  const { mutateAsync: sendSetup } = useMutation(actMutation(ACT_KIND.WORKSPACE_BILLING_SETUP));
  const { mutateAsync: sendPortal } = useMutation(actMutation(ACT_KIND.WORKSPACE_BILLING_PORTAL));
  const { mutate: readHeldAgain } = useMutation(workspaceBillingRetryMutation());
  const opening = useAsyncAction(rejectionWords);
  const workspaceId = workspace.id;

  const state = status.blocked
    ? { tone: SETTINGS_ROW_STATE.ATTENTION, name: WORDS.BLOCKED, line: WORDS.BLOCKED_LINE }
    : status.setUp
      ? undefined
      : { tone: SETTINGS_ROW_STATE.PLAIN, name: WORDS.NOT_SET_UP, line: WORDS.NOT_SET_UP_LINE };

  let setupSent = false;

  const press = () =>
    void opening
      .run(async () => {
        const current = await askAct(ACT_KIND.WORKSPACE_BILLING_STATUS, { workspaceId }).finally(
          () => readHeldAgain({ workspaceId }),
        );

        setupSent = !current.setUp;
        await (current.setUp ? sendPortal({ workspaceId }) : sendSetup({ workspaceId }));
      })
      .then((opened) => {
        if (opened && setupSent) onSetupOpened();
      });

  return (
    <SettingsSection {...settingsSectionHead(SECTION.BILLING_STATUS)}>
      <SettingsRow
        label={WORDS.STATUS}
        description={
          state === undefined ? undefined : (
            <SettingsRowStateLine state={state.tone}>
              {state.name}. {state.line}
            </SettingsRowStateLine>
          )
        }
        error={replayMaskedError(refusedShown(opening.refusal, FAILURE_SURFACE.WORKSPACE_BILLING))}
      >
        {() => (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={opening.running}
            busyLabel={status.setUp ? WORDS.MANAGING : WORDS.SETTING_UP}
            onClick={press}
          >
            {status.setUp ? WORDS.MANAGE : WORDS.SET_UP}
          </Button>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}

export function BillingPage({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId?: string | undefined;
}): React.JSX.Element {
  return managesWorkspace(workspace) ? (
    <ManagedBillingPage key={workspace.id} workspace={workspace} readerId={readerId} />
  ) : (
    <UsageMonthSections key={workspace.id} workspace={workspace} readerId={readerId} />
  );
}

function ManagedBillingPage({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string | undefined;
}): React.JSX.Element {
  const [waitingSince, setWaitingSince] = useState<number | undefined>(undefined);

  const held = useHeldBilling(workspace.id);

  const { mutate: readHeldAgain, mutateAsync: readHeldAgainNow } = useMutation(
    workspaceBillingRetryMutation(),
  );

  const awaitingSetup = (setUp: boolean | undefined) =>
    waitingSince !== undefined && Date.now() - waitingSince < SETUP_POLL_LIMIT_MS && setUp !== true
      ? SETUP_POLL_MS
      : false;

  const heldStatus = heldValue(held);

  useEffect(() => {
    readHeldAgain({ workspaceId: workspace.id });
  }, [workspace.id, readHeldAgain]);

  useQuery({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_SETUP_AWAITED, workspace.id],
    queryFn: () => readHeldAgainNow({ workspaceId: workspace.id }).then(() => null),
    enabled: waitingSince !== undefined,
    refetchInterval: () => awaitingSetup(heldStatus?.setUp),
    notifyOnChangeProps: [],
  });

  const status = heldStatus;

  const failed = held.standing === HELD_STANDING.NEVER_FAILED;

  if (status === undefined && failed) {
    return (
      <SettingsSection>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={held}
          onRetry={() => readHeldAgain({ workspaceId: workspace.id })}
        />
      </SettingsSection>
    );
  }

  if (status === undefined) {
    return <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[ROW_SKELETON]} />;
  }

  return (
    <Fragment key={workspace.id}>
      <UsageSection status={status} />
      <StatusSection
        workspace={workspace}
        status={status}
        onSetupOpened={() => setWaitingSince(Date.now())}
      />
      <UsageMonthSections workspace={workspace} readerId={readerId} />
    </Fragment>
  );
}
