import { BILLING_USAGE_KIND, type BillingStatusAnswer } from "@repo/features/billing-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readingWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  Button,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsRowValue,
  SettingsSection,
} from "@repo/ui";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { billingStatusQuery } from "../billing.js";
import { refusedShown } from "../failure-report.js";
import { ReadFailed, replayMaskedError } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

/**
 * billing-page.tsx -- Settings › Billing: this month's usage against the included allowance, and where billing is set up and managed, for a workspace's owners and admins.
 *
 * It stands only while the service answers that billing is on
 * (`useBillingShown`). Usage is the ledger's month read, one total per kind,
 * so the totals match the ledger; what is left of the included allowance
 * and what is owed past it come from the same read.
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
} as const;

/** What each kind of usage is called, a kind a newer service adds read by its own name. */
const USAGE_KIND_WORDS = new Map<string, string>([
  [BILLING_USAGE_KIND.SANDBOX_SESSION, "Cloud agents"],
]);

/** How often the status is read while setup is awaited, in milliseconds. */
const SETUP_POLL_MS = 5_000;

/** How long the status is read after Checkout opens before the page gives up waiting, in milliseconds. */
const SETUP_POLL_LIMIT_MS = 120_000;

const MICRO_USD_PER_USD = 1_000_000;

/** Micro-dollars as dollars and cents, as an invoice would say them. */
function dollarsOf(microUsd: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    microUsd / MICRO_USD_PER_USD,
  );
}

/** The total of every kind's usage this month, in micro-dollars. */
function usageTotal(status: BillingStatusAnswer): number {
  return status.usage.reduce((sum, each) => sum + each.amountMicroUsd, 0);
}

/** A usage row while billing is read. */
const ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
};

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
  onSetupOpened,
}: {
  workspace: Workspace;
  status: BillingStatusAnswer;
  /** Whether the latest read of the status failed, so `status` may no longer say whether billing is set up. */
  stale: boolean;
  /** Called once Stripe's Checkout has opened, so the page reads the status until setup is recorded. */
  onSetupOpened: () => void;
}): React.JSX.Element {
  const { mutateAsync: sendSetup } = useMutation(actMutation(ACT_KIND.WORKSPACE_BILLING_SETUP));
  const { mutateAsync: sendPortal } = useMutation(actMutation(ACT_KIND.WORKSPACE_BILLING_PORTAL));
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

  // Note that the read is the press's own act for the pressed workspace, outside Query: the page's observer may have moved to another workspace by the time it answers, a fetch on the key would join a read already out (a focus refetch, the setup poll) that may have left before the card was recorded, and a canceled fetch answers the cached status. What it reads is written to the workspace's query, so the page draws it too.
  const readNow = async () => {
    const fresh = await askAct(ACT_KIND.WORKSPACE_BILLING_STATUS, { workspaceId });
    const { queryKey } = billingStatusQuery(workspaceId);
    // Note that a read on the key that left before this one is canceled before the answer is written, so it never lands over it; nothing awaits that read's answer.
    await queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData(queryKey, fresh);

    return fresh;
  };

  const press = () =>
    void opening
      .run(async () => {
        const current = stale ? await readNow() : status;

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

/** Settings › Billing over one workspace, read as the page opens; keyed to the workspace so another reads its own. */
export function BillingPage({ workspace }: { workspace: Workspace }): React.JSX.Element {
  // Note that setup is recorded by Stripe's webhook, which may land after the member returns, so once Checkout has opened the page reads the status every few seconds until it shows setup.
  const [waitingSince, setWaitingSince] = useState<number | undefined>(undefined);

  const billing = useQuery({
    ...billingStatusQuery(workspace.id),
    // Note that a hidden tab is never polled (`refetchIntervalInBackground` stays off), and the reading gives up after a bound, so a tab left open does not poll for ever.
    refetchInterval: (query) =>
      waitingSince !== undefined &&
      Date.now() - waitingSince < SETUP_POLL_LIMIT_MS &&
      query.state.data?.setUp !== true
        ? SETUP_POLL_MS
        : false,
  });

  const status = billing.data;

  // Note that a failed refetch (the read on regained focus) keeps the billing already drawn, so the failure stands only where nothing was ever read.
  if (status === undefined && billing.isError) {
    return (
      <SettingsSection>
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
          error={billing.error}
          onRetry={() => void billing.refetch()}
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
        onSetupOpened={() => setWaitingSince(Date.now())}
      />
    </Fragment>
  );
}
