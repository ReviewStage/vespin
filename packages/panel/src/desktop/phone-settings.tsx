import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  SETTINGS_PAGE_GROUP,
  SETTINGS_PAGE_GROUP_HEADING,
  SETTINGS_VIEW,
  type SettingsPageGroup,
  type SettingsView,
} from "@repo/settings/settings-views";
import {
  SETTINGS_ROW_DENSITY,
  SETTINGS_ROW_LEAD,
  SettingsLinkRow,
  SettingsRowMark,
  SettingsSection,
  useMenu,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { ACTOR_SIZE } from "../actor-ref.js";
import { useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { settingsPageOf, type shownSettingsPageGroups } from "../settings/pages.js";
import type { PressIntent } from "../view-warming.js";
import { ActionMenu } from "./action-menu.js";
import { PhoneAccountRows } from "./phone-account.js";
import { AccountAvatar } from "./sidebar-foot.js";

export const PAGE_ACTIONS = "Settings page actions";

interface PageDoors {
  readonly onOpen: (view: SettingsView) => void;
  readonly intentOf: (view: SettingsView) => PressIntent | undefined;
}

type SignedInAccount = Extract<AccountSnapshot, { status: typeof ACCOUNT_STATUS.SIGNED_IN }>;

function PageRow({
  view,
  doors,
  account,
}: {
  view: SettingsView;
  doors: PageDoors;
  account?: SignedInAccount;
}): React.JSX.Element {
  const page = settingsPageOf(view);
  const menu = useMenu(true);
  const links = useLinkItems()({ kind: LINK_DESTINATION.SETTINGS, page: view });
  const openInTab = useOpenInTab()({ kind: LINK_DESTINATION.SETTINGS, page: view });

  const words =
    account === undefined
      ? {
          density: SETTINGS_ROW_DENSITY.LIST,
          leading: <SettingsRowMark>{page.icon}</SettingsRowMark>,
          label: page.title,
        }
      : {
          lead: SETTINGS_ROW_LEAD.FACE,
          leading: <AccountAvatar account={account} size={ACTOR_SIZE.CARD} />,
          label: <ReplayPrivate>{account.name ?? account.email}</ReplayPrivate>,
          description:
            account.name === undefined ? undefined : <ReplayPrivate>{account.email}</ReplayPrivate>,
        };

  return (
    <>
      <SettingsLinkRow
        {...words}
        onOpen={() => doors.onOpen(view)}
        press={{
          roving: true,
          onOpenInTab: openInTab,
          ...doors.intentOf(view),
          contextMenu: links.length === 0 ? undefined : menu.contextMenu(),
        }}
      />
      {menu.drawn === undefined || links.length === 0 ? null : (
        <ActionMenu label={PAGE_ACTIONS} menu={menu.drawn} groups={[links]} onClose={menu.close} />
      )}
    </>
  );
}

function groupTitle(group: SettingsPageGroup, listed: Workspace | undefined): ReactNode {
  return group === SETTINGS_PAGE_GROUP.WORKSPACE && listed !== undefined ? (
    <ReplayPrivate>{listed.name}</ReplayPrivate>
  ) : (
    SETTINGS_PAGE_GROUP_HEADING[group]
  );
}

export function PhoneSettingsHome({
  account,
  listed,
  groups,
  doors,
}: {
  account: AccountSnapshot;
  listed: Workspace | undefined;
  groups: ReturnType<typeof shownSettingsPageGroups>;
  doors: PageDoors;
}): React.JSX.Element {
  const signedIn = account.status === ACCOUNT_STATUS.SIGNED_IN ? account : undefined;

  return (
    <div className="flex flex-col gap-page-section-gap">
      {signedIn === undefined ? null : (
        <SettingsSection>
          <PageRow view={SETTINGS_VIEW.ACCOUNT} doors={doors} account={signedIn} />
        </SettingsSection>
      )}
      {groups.map(({ group, pages }) => (
        <SettingsSection key={group} title={groupTitle(group, listed)}>
          {pages
            .filter((view) => signedIn === undefined || view !== SETTINGS_VIEW.ACCOUNT)
            .map((view) => (
              <PageRow key={view} view={view} doors={doors} />
            ))}
        </SettingsSection>
      ))}
      <PhoneAccountRows account={account} />
    </div>
  );
}
