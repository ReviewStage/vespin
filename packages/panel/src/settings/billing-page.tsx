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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark, actorMarkWidth, PersonName } from "../actor-ref.js";
import { billingStatusQuery, dollarsOf, useBillingUsage, useHeldBilling } from "../billing.js";
import { refusedShown } from "../failure-report.js";
import { workspaceBillingRetryMutation, workspaceMembersQuery } from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { UsageActivitySections } from "./usage-activity.js";
import { UsageBreakdownSections } from "./usage-breakdown.js";
import { UsageByDaySection, UsageByDaySkeleton } from "./usage-by-day.js";
import { UsageTokensSections } from "./usage-tokens.js";

/**
 * billing-page.tsx -- Settings › Billing: this month's usage against the included allowance, where billing is set up and managed, and a month of usage by day and by member, for a workspace's owners and admins; a member's own month for any other member.
 *
 * It stands only while the service answers that billing is on
 * (`useBillingShown`). Usage is the ledger's month read, one total per kind,
 * so the totals match the ledger; what is left of the included allowance
 * and what is owed past it come from the same read. Under it, a month
 * picked from those the ledger holds usage in, this one at first, is read
 * day by day and member by member (`usage-by-day.tsx`), and the usage by
 * member is that month's days summed, so its rows add up to the bars above
 * them, and this month's to the total at the top; a member reads their own
 * rows of it alone. A member's amount is theirs, not the app's words, so
 * session replay masks it (`ReplayMask`) under the page's unmask.
 */

/** The words the page says. */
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

/** What each kind of usage is called, a kind a newer service adds read by its own name. */
const USAGE_KIND_WORDS = new Map<string, string>([
  [BILLING_USAGE_KIND.SANDBOX_SESSION, "Cloud agents"],
]);

/** How often the status is read while setup is awaited, in milliseconds. */
const SETUP_POLL_MS = 5_000;

/** How long the status is read after Checkout opens before the page gives up waiting, in milliseconds. */
const SETUP_POLL_LIMIT_MS = 120_000;

/** The total of every kind's usage this month, in micro-dollars. */
function usageTotal(status: BillingStatusAnswer): number {
  return status.usage.reduce((sum, each) => sum + each.amountMicroUsd, 0);
}

/** A usage row while billing is read. */
const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
};

/** A member's row of the usage by member while it is read: their face, their name, and the amount. */
const MEMBER_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  mark: actorMarkWidth(ACTOR_SIZE.ROW),
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

/** The reader's own usage while it is read: the amount alone. */
const OWN_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
};

/** A member's total over a month, in micro-dollars; the usage that was no member's under a null id. */
interface MemberTotal {
  readonly userId: string | null;
  readonly amountMicroUsd: number;
}

/** The month's total for each member that has days in it, summed from the days, so the rows add up to the days drawn above them. */
function memberTotals(days: BillingDailyUsageAnswer["days"]): readonly MemberTotal[] {
  const totals = new Map<string | null, number>();

  for (const row of days)
    totals.set(row.userId, (totals.get(row.userId) ?? 0) + row.amountMicroUsd);

  return [...totals.entries()].map(([userId, amountMicroUsd]) => ({ userId, amountMicroUsd }));
}

/** A row of the usage by member's face and name. */
interface UsageFace {
  readonly actor: Actor;
  readonly name: React.ReactNode;
}

/** Who a row of the usage by member stands for: a member by their face and name, the usage that was no member's as the workspace's drive, and one who left as a former member. */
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

/** What the chart calls a member of the month: their name, the workspace's drive, or a former member. */
function usageName(userId: string | null, member: WorkspaceMember | undefined): string {
  if (userId === null) return WORDS.DRIVE;

  return member === undefined ? WORDS.FORMER : member.name;
}

/**
 * Usage by member, for an owner or admin: each member's month, the most
 * first, the usage that was no member's last, named from the members read
 * the Workspace page reads; a member no longer listed reads as a former one.
 */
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
  // The most first, the workspace's drive last whatever it cost.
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

/** Your usage, for a member who does not manage the workspace: their own cloud agents' month. */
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

/**
 * The sections that read one month of the ledger: Usage by day, with the
 * month's pop-up, then Usage by member for an owner or admin, or Your usage
 * for any other member. Note that a member's rows are picked by their id
 * rather than taken whole, because a read made while the reader still
 * managed the workspace holds every member's rows under the same key.
 */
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

  // Note that the names wait on the members read, unless it failed, where every row reads as a former member's rather than standing unread.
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

/** Usage's rows: each kind's total, then what is left of the included usage and what is owed past it. */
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

/** Where billing stands, with Set up billing where it is not set up and Manage billing where it is. */
function StatusSection({
  workspace,
  status,
  stale,
  instant,
  onSetupOpened,
}: {
  workspace: Workspace;
  status: BillingStatusAnswer;
  /** Whether the latest read of the status failed, so `status` may no longer say whether billing is set up. */
  stale: boolean;
  /** Whether the host holds the status (Instant surfaces), which may be a launch's kept copy or one whose latest read failed unsaid, so a press always reads it afresh. */
  instant: boolean;
  /** Called once Stripe's Checkout has opened, so the page reads the status until setup is recorded. */
  onSetupOpened: () => void;
}): React.JSX.Element {
  const { mutateAsync: sendSetup } = useMutation(actMutation(ACT_KIND.WORKSPACE_BILLING_SETUP));
  const { mutateAsync: sendPortal } = useMutation(actMutation(ACT_KIND.WORKSPACE_BILLING_PORTAL));
  const { mutate: readHeldAgain } = useMutation(workspaceBillingRetryMutation());
  // Note that a second press while the browser is being sent is taken as none.
  const opening = useAsyncAction(rejectionWords);
  const queryClient = useQueryClient();
  const workspaceId = workspace.id;

  // Note that billing set up and in good standing says nothing beside its Manage billing button.
  const state = status.blocked
    ? { tone: SETTINGS_ROW_STATE.ATTENTION, name: WORDS.BLOCKED, line: WORDS.BLOCKED_LINE }
    : status.setUp
      ? undefined
      : { tone: SETTINGS_ROW_STATE.PLAIN, name: WORDS.NOT_SET_UP, line: WORDS.NOT_SET_UP_LINE };

  // Note that a status whose refresh failed may still say setup is missing after Checkout saved the card, so the press reads it again first and opens the Stripe page the fresh status calls for; a read that fails again is the press's refusal.
  let setupSent = false;

  const press = () =>
    void opening
      .run(async () => {
        // Note that the read is fetched on the pressed workspace's own key, never through the page's observer, which may have moved to another workspace by the time it answers; under Instant surfaces it is asked of the host for that workspace, and the read the host holds is asked again to draw it.
        const current = instant
          ? await askAct(ACT_KIND.WORKSPACE_BILLING_STATUS, { workspaceId }).finally(() =>
              readHeldAgain({ workspaceId }),
            )
          : stale
            ? await queryClient.fetchQuery({ ...billingStatusQuery(workspaceId), staleTime: 0 })
            : status;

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

/** Settings › Billing over one workspace, read as the page opens: the whole of it for an owner or admin, and their own usage for any other member. */
export function BillingPage({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  /** The reader's account id, whose own row of the usage by member wears You; none where signed out. */
  readerId?: string | undefined;
}): React.JSX.Element {
  // Keyed to the workspace, so another reads its own.
  return managesWorkspace(workspace) ? (
    <ManagedBillingPage key={workspace.id} workspace={workspace} readerId={readerId} />
  ) : (
    <UsageMonthSections key={workspace.id} workspace={workspace} readerId={readerId} />
  );
}

/** Settings › Billing for an owner or admin, read as the page opens. */
function ManagedBillingPage({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string | undefined;
}): React.JSX.Element {
  // Note that setup is recorded by Stripe's webhook, which may land after the member returns, so once Checkout has opened the page reads the status every few seconds until it shows setup.
  const [waitingSince, setWaitingSince] = useState<number | undefined>(undefined);

  // Under Instant surfaces the host holds the status, kept across a launch and read again as the window comes forward, so it draws at once.
  const { instant, held } = useHeldBilling(workspace.id);

  const { mutate: readHeldAgain, mutateAsync: readHeldAgainNow } = useMutation(
    workspaceBillingRetryMutation(),
  );

  // Note that a hidden tab is never polled (`refetchIntervalInBackground` stays off), and the reading gives up after a bound, so a tab left open does not poll for ever.
  const awaitingSetup = (setUp: boolean | undefined) =>
    waitingSince !== undefined && Date.now() - waitingSince < SETUP_POLL_LIMIT_MS && setUp !== true
      ? SETUP_POLL_MS
      : false;

  const billing = useQuery({
    ...billingStatusQuery(workspace.id),
    enabled: !instant,
    refetchInterval: (query) => awaitingSetup(query.state.data?.setUp),
  });

  const heldStatus = heldValue(held);

  // Note that the page opening asks the held read again, since the door that shows Billing may already hold it, so the usage drawn at once is read afresh beside it.
  useEffect(() => {
    if (instant) readHeldAgain({ workspaceId: workspace.id });
  }, [instant, workspace.id, readHeldAgain]);

  // Note that this query answers nothing the page draws: under Instant surfaces its schedule asks the host's held read again while setup is awaited, which the page draws through `useHeld`.
  useQuery({
    queryKey: [QUERY_ROOT.WORKSPACE_BILLING_SETUP_AWAITED, workspace.id],
    queryFn: () => readHeldAgainNow({ workspaceId: workspace.id }).then(() => null),
    enabled: instant && waitingSince !== undefined,
    refetchInterval: () => awaitingSetup(heldStatus?.setUp),
    notifyOnChangeProps: [],
  });

  const status = instant ? heldStatus : billing.data;

  // Note that a failed refetch (the read on regained focus) keeps the billing already drawn, so the failure stands only where nothing was ever read.
  const failed = instant ? held.standing === HELD_STANDING.NEVER_FAILED : billing.isError;

  if (status === undefined && failed) {
    return (
      <SettingsSection>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={instant ? held : billing.error}
          onRetry={() =>
            instant ? readHeldAgain({ workspaceId: workspace.id }) : void billing.refetch()
          }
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
        stale={billing.isError}
        instant={instant}
        onSetupOpened={() => setWaitingSince(Date.now())}
      />
      <UsageMonthSections workspace={workspace} readerId={readerId} />
    </Fragment>
  );
}
