import { BILLING_USAGE_KIND, type BillingStatusAnswer } from "@repo/features/billing-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { formatUsd } from "@repo/features/number-format";
import { loadingWords, readFailedWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ValueRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { openInSafari } from "../../../open-link.js";
import { useHeldBilling } from "../../../settings-billing.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const MICRO_USD_PER_USD = 1_000_000;

const BILLING_WORDS = {
  USAGE: "Spend this month",
  USAGE_CAPTION: "This month in UTC; usage past the included amount is billed at month's end.",
  INCLUDED_LEFT: "Included usage left",
  OWED: "Owed past included usage",
  PAYMENT: "Payment",
  CARD: "Card",
  CARD_SET_UP: "Set up",
  NOT_SET_UP: "Not set up",
  NOT_SET_UP_LINE: "Add one to pay for usage past the included amount.",
  BLOCKED: "Blocked by a failed payment",
  BLOCKED_LINE: "An invoice could not be collected, so new cloud agents are held until it is paid.",
  SET_UP: "Set up billing",
  MANAGE: "Manage billing",
  OUT_LINE: "The card, invoices and usage by day are kept on vespin.dev.",
  READING: loadingWords("billing"),
  READ_FAILED: readFailedWords("billing"),
} as const;

const USAGE_KIND_WORDS = new Map<string, string>([
  [BILLING_USAGE_KIND.SANDBOX_SESSION, "Cloud agents"],
]);

const NO_USAGE = [{ kind: BILLING_USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 0 }];

function dollars(microUsd: number): string {
  return formatUsd(microUsd / MICRO_USD_PER_USD);
}

function cardWords(status: BillingStatusAnswer) {
  if (status.blocked) return { value: BILLING_WORDS.BLOCKED, line: BILLING_WORDS.BLOCKED_LINE };

  return status.setUp
    ? { value: BILLING_WORDS.CARD_SET_UP, line: undefined }
    : { value: BILLING_WORDS.NOT_SET_UP, line: BILLING_WORDS.NOT_SET_UP_LINE };
}

export default function BillingScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return (
    <BillingPage
      key={chosen.id}
      workspace={chosen}
      link={linkOf(
        { kind: LINK_DESTINATION.SETTINGS, page: SETTINGS_VIEW.BILLING },
        linkWorkspaceStep(chosen.id, workspaces),
      )}
    />
  );
}

function BillingPage({
  workspace,
  link,
}: {
  readonly workspace: Workspace;
  readonly link: string;
}) {
  const acts = useHostActs();
  const held = useHeldBilling(workspace);
  const status = heldValue(held);

  if (status === undefined) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {held.standing === HELD_STANDING.NEVER_FAILED ? (
          <EmptyState
            title={BILLING_WORDS.READ_FAILED}
            symbol={GLYPH.FAILED}
            readFailed
            retry={() =>
              void acts[ACT_KIND.WORKSPACE_BILLING_RETRY]({ workspaceId: workspace.id }).catch(
                (cause: unknown) => console.error("Failed to refetch billing.", cause),
              )
            }
          />
        ) : (
          <SettingsForm>
            <ListSection>
              <LoadingRow words={BILLING_WORDS.READING} />
            </ListSection>
          </SettingsForm>
        )}
      </Screen>
    );
  }

  const used = status.usage.reduce((sum, each) => sum + each.amountMicroUsd, 0);
  const left = Math.max(0, status.includedMicroUsd - used);
  const card = cardWords(status);

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        <ListSection title={BILLING_WORDS.USAGE} footer={BILLING_WORDS.USAGE_CAPTION}>
          {(status.usage.length === 0 ? NO_USAGE : status.usage).map((each) => (
            <ValueRow
              key={each.kind}
              label={USAGE_KIND_WORDS.get(each.kind) ?? each.kind}
              value={dollars(each.amountMicroUsd)}
            />
          ))}
          <ValueRow
            label={BILLING_WORDS.INCLUDED_LEFT}
            value={`${dollars(left)} of ${dollars(status.includedMicroUsd)}`}
          />
          <ValueRow label={BILLING_WORDS.OWED} value={dollars(status.owedMicroUsd)} />
        </ListSection>
        <ListSection title={BILLING_WORDS.PAYMENT} footer={card.line}>
          <ValueRow label={BILLING_WORDS.CARD} value={card.value} />
        </ListSection>
        <ListSection footer={BILLING_WORDS.OUT_LINE}>
          <PushRow
            symbol={GLYPH.BILLING}
            label={status.setUp ? BILLING_WORDS.MANAGE : BILLING_WORDS.SET_UP}
            goes={PUSH_ROW_GOES.OUT}
            onPress={() => openInSafari(link)}
            testId="billing-manage"
          />
        </ListSection>
      </SettingsForm>
    </Screen>
  );
}
