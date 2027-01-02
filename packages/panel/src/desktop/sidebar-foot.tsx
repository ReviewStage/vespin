import {
  ACCOUNT_STATUS,
  type AccountSnapshot,
  signedInAccountId,
} from "@repo/credentials/snapshot";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { BUILD_TOO_OLD_WORDS, VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HOST_CAPABILITY } from "@repo/settings";
import type { UpdateControl } from "@repo/settings/settings-controls";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { UPDATE_STATUS } from "@repo/settings/update";
import { updateInSidebar } from "@repo/settings/update-row";
import {
  BUTTON_CORNERS,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  type ButtonVariant,
  CALL_CARD_SURFACE,
  ExternalIcon,
  FoldingButton,
  type FoldingButtonHint,
  GearIcon,
  IconButton,
  KeyboardIcon,
  NAV_ITEM_VARIANT,
  NavItem,
  ProviderMark,
  riseAbove,
  SidebarAccountRow,
  SidebarFoot as SidebarFootBox,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  Tooltip,
  UpdateIcon,
  useMenu,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import {
  ChartColumnIcon,
  LifeBuoyIcon,
  LogOutIcon,
  MailIcon,
  MessageSquareIcon,
  NewspaperIcon,
  UserRoundIcon,
} from "lucide-react";
import { type Ref, useMemo, useRef, useState } from "react";
import { pressMutation } from "../act-mutations.js";
import { ACTOR_KIND, type Actor, accountActor, SOMEONE_REASON } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, type ActorSize } from "../actor-ref.js";
import { runAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { CallCardDock, useCallCardStanding } from "../call/standing-call.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useOpenPerson } from "../person-door.js";
import { signOutSayingFailure } from "../settings/account-section.js";
import { SidebarTip } from "../tips/sidebar-tip.js";
import { useReadyToastStanding } from "../update-toast.js";
import { USAGE_WORDS } from "../usage-plans.js";
import {
  selectCapability,
  selectFixtureMode,
  selectUpdateNeeded,
  useAppStateSlice,
} from "../use-app-state.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "./action-menu.js";
import { OfflineMark } from "./offline-mark.js";
import { usePlacePreload } from "./place-preload.js";
import { UsagePopover } from "./usage-popover.js";
import { UsageStrip, useUsageStrip } from "./usage-strip.js";

const ISSUES_URL = "https://github.com/stageinc/vespin/issues";

const NOBODY_SIGNED_IN: Actor = { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED };

export function AccountAvatar({
  account,
  size = ACTOR_SIZE.ACCOUNT,
}: {
  account: AccountSnapshot;
  size?: ActorSize | undefined;
}): React.JSX.Element {
  if (account.status !== ACCOUNT_STATUS.SIGNED_IN) {
    return <ActorMark actor={NOBODY_SIGNED_IN} size={size} />;
  }

  return (
    <ReplayPrivate>
      <ActorMark actor={accountActor(account)} size={size} />
    </ReplayPrivate>
  );
}

interface UpdatePillLook {
  word: string;
  hint: string;
  icon: React.JSX.Element;
  variant: ButtonVariant;
  onClick: () => void;
}

function UpdatePill({ word, hint, icon, variant, onClick }: UpdatePillLook): React.JSX.Element {
  const saying = useMemo<FoldingButtonHint>(
    () =>
      ({ children }) => <Tooltip label={hint}>{children}</Tooltip>,
    [hint],
  );

  return (
    <span className="sidebar-update flex flex-none">
      <FoldingButton
        label={word}
        icon={icon}
        variant={variant}
        corners={BUTTON_CORNERS.ROUND}
        size={BUTTON_SIZE.COMPACT}
        onClick={onClick}
        hint={saying}
      />
    </span>
  );
}

function useSidebarUpdatePill(updates: UpdateControl): UpdatePillLook | undefined {
  const { update } = updates;

  const offered = useAppStateSlice(selectCapability(HOST_CAPABILITY.UPDATES)) === true;

  const updateNeeded = useAppStateSlice(selectUpdateNeeded) === true;

  const toastStanding = useReadyToastStanding();

  const fixtureMode = useAppStateSlice(selectFixtureMode);

  if (!offered || fixtureMode) return undefined;

  if (updateNeeded && update.status === UPDATE_STATUS.IDLE) {
    return {
      word: "Update",
      hint: `${BUILD_TOO_OLD_WORDS}. Check for the update.`,
      icon: <UpdateIcon />,
      variant: BUTTON_VARIANT.DANGER_TINT,
      onClick: () => void updates.onCheck(),
    };
  }

  if (!updateInSidebar(update)) return undefined;

  if (update.status === UPDATE_STATUS.READY) {
    if (toastStanding) return undefined;

    return {
      word: "Restart",
      hint: `Restart to update to ${update.latestVersion}`,
      icon: <UpdateIcon />,
      variant: BUTTON_VARIANT.WORKING_TINT,
      onClick: updates.onInstall,
    };
  }

  if (update.status !== UPDATE_STATUS.ERROR || update.latestVersion === undefined) {
    return undefined;
  }

  return {
    word: "Download",
    hint: `Couldn't install ${update.latestVersion}. Download it from GitHub.`,
    icon: <ExternalIcon />,
    variant: BUTTON_VARIANT.DANGER_TINT,
    onClick: updates.onOpenLatest,
  };
}

function AccountHeading({
  account,
}: {
  account: Extract<AccountSnapshot, { status: typeof ACCOUNT_STATUS.SIGNED_IN }>;
}): React.JSX.Element {
  return (
    <>
      {account.name === undefined ? null : (
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          truncate
          className="account-menu-name font-ui-semibold text-foreground"
        >
          <ReplayPrivate>{account.name}</ReplayPrivate>
        </Text>
      )}
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.INHERIT}
        truncate
        className="account-menu-email text-muted-foreground"
      >
        <ReplayPrivate>{account.email}</ReplayPrivate>
      </Text>
    </>
  );
}

export const ACCOUNT_WORDS = {
  PROFILE: "Your profile",
  FEEDBACK: "Send feedback",
  HELP: "Help",
} as const;

export function useOpenProfile(account: AccountSnapshot): (() => void) | undefined {
  const openPerson = useOpenPerson();
  const accountId = signedInAccountId(account);

  return openPerson === undefined || accountId === undefined
    ? undefined
    : () => openPerson(accountId);
}

export function useHelpItems(): MenuAction[] {
  const { mutate: sendEmail } = useMutation(pressMutation(ACT_KIND.CONTACT_EMAIL));

  return [
    {
      label: "GitHub",
      icon: <ProviderMark provider={INTEGRATION_PROVIDER.GITHUB} />,
      onSelect: () => appPlatform().openGitHub(ISSUES_URL),
    },
    { label: "Email us", icon: <MailIcon />, onSelect: () => sendEmail() },
  ];
}

function accountMenuGroups(
  signedIn: boolean,
  finger: boolean,
  helpItems: MenuAction[],
  acts: {
    onProfile: (() => void) | undefined;
    onUsage: () => void;
    onOpenChangelog: () => void;
    onSignOut: () => void;
  },
): MenuEntry[][] {
  const profile =
    acts.onProfile === undefined
      ? []
      : [{ label: ACCOUNT_WORDS.PROFILE, icon: <UserRoundIcon />, onSelect: acts.onProfile }];

  const usage = signedIn
    ? [{ label: USAGE_WORDS.TITLE, icon: <ChartColumnIcon />, onSelect: acts.onUsage }]
    : [];

  const own = [...profile, ...usage];

  const groups: MenuEntry[][] = [
    ...(own.length === 0 ? [] : [own]),
    [
      { label: "What's new", icon: <NewspaperIcon />, onSelect: acts.onOpenChangelog },
      ...(finger
        ? []
        : [
            {
              label: "Keyboard shortcuts",
              icon: <KeyboardIcon />,
              command: APP_COMMAND.KEYBOARD_SHORTCUTS,
              onSelect: () => runAppCommand(APP_COMMAND.KEYBOARD_SHORTCUTS),
            },
          ]),
      {
        label: ACCOUNT_WORDS.HELP,
        icon: <LifeBuoyIcon />,
        items: helpItems,
      },
    ],
  ];

  if (signedIn)
    groups.push([{ label: VERB.SIGN_OUT, icon: <LogOutIcon />, onSelect: acts.onSignOut }]);

  return groups;
}

function useAccountMenuGroups(
  account: AccountSnapshot,
  onUsage: () => void,
  onSignOut: () => Promise<void>,
): MenuEntry[][] {
  const { mutate: openChangelog } = useMutation(pressMutation(ACT_KIND.UPDATE_OPEN_CHANGELOG));
  const onProfile = useOpenProfile(account);
  const helpItems = useHelpItems();
  const finger = useCoarsePointer();

  return accountMenuGroups(account.status === ACCOUNT_STATUS.SIGNED_IN, finger, helpItems, {
    onProfile,
    onUsage,
    onOpenChangelog: () => openChangelog(),
    onSignOut: () => void signOutSayingFailure(onSignOut),
  });
}

function AccountMenu({
  ref,
  account,
  shown,
  onUsage,
  onSignOut,
}: {
  ref: Ref<HTMLButtonElement>;
  account: AccountSnapshot;
  shown: boolean;
  onUsage: () => void;
  onSignOut: () => Promise<void>;
}): React.JSX.Element {
  const signedIn = account.status === ACCOUNT_STATUS.SIGNED_IN;
  const { drawn, close, trigger } = useMenu(shown);
  const groups = useAccountMenuGroups(account, onUsage, onSignOut);

  return (
    <>
      <NavItem
        ref={ref}
        variant={NAV_ITEM_VARIANT.IDENTITY}
        icon={<AccountAvatar account={account} size={ACTOR_SIZE.ROW} />}
        menu={trigger(riseAbove)}
      >
        {signedIn ? (
          <ReplayPrivate>{account.name ?? account.email}</ReplayPrivate>
        ) : (
          "Not signed in"
        )}
      </NavItem>
      {drawn === undefined ? null : (
        <ActionMenu
          label="Account"
          menu={drawn}
          heading={signedIn ? <AccountHeading account={account} /> : undefined}
          groups={groups}
          onClose={close}
        />
      )}
    </>
  );
}

export function SidebarFoot({
  account,
  updates,
  shown,
  settingsOpen,
  callDocked,
  workspaceId,
  onSettings,
  onSettingsPreload,
  onSignOut,
}: {
  account: AccountSnapshot;
  updates: UpdateControl;
  callDocked: boolean;
  workspaceId: string | undefined;
  shown: boolean;
  settingsOpen: boolean;
  onSettings: (() => void) | undefined;
  onSettingsPreload: () => void;
  onSignOut: () => Promise<void>;
}): React.JSX.Element {
  const preloadSettings = usePlacePreload(onSettingsPreload);
  const pill = useSidebarUpdatePill(updates);
  const toastStanding = useReadyToastStanding();
  const callStanding = useCallCardStanding(callDocked);
  const roomy = shown && callDocked && !callStanding && pill === undefined && !toastStanding;

  const signedIn = account.status === ACCOUNT_STATUS.SIGNED_IN;
  const accountRow = useRef<HTMLButtonElement>(null);
  const usageStrip = useRef<HTMLButtonElement>(null);
  const [usageOpen, setUsageOpen] = useState(false);

  if (usageOpen && !(shown && signedIn)) setUsageOpen(false);

  const usage = useUsageStrip(shown && signedIn);
  const stripShown = usage.lines.length > 0;

  return (
    <SidebarFootBox>
      <CallCardDock docked={callDocked} surface={CALL_CARD_SURFACE.SIDEBAR} />
      <SidebarTip accountId={signedInAccountId(account)} workspaceId={workspaceId} roomy={roomy} />
      {stripShown ? (
        <UsageStrip
          ref={usageStrip}
          usage={usage}
          expanded={usageOpen}
          onClick={() => setUsageOpen((open) => !open)}
        />
      ) : null}
      <SidebarAccountRow>
        <AccountMenu
          ref={accountRow}
          account={account}
          shown={shown}
          onUsage={() => setUsageOpen(true)}
          onSignOut={onSignOut}
        />
        <OfflineMark />
        {pill === undefined ? null : <UpdatePill {...pill} />}
        <span className="sidebar-foot-end flex flex-none">
          <Tooltip label={ACCOUNT_WORDS.FEEDBACK} fixedCopy>
            <IconButton
              icon={<MessageSquareIcon />}
              label={ACCOUNT_WORDS.FEEDBACK}
              onClick={() => runAppCommand(APP_COMMAND.SEND_FEEDBACK)}
            />
          </Tooltip>
          {onSettings === undefined ? null : (
            <Tooltip label="Settings" keys={commandKeys(APP_COMMAND.SETTINGS)} fixedCopy>
              <IconButton
                icon={<GearIcon />}
                label="Settings"
                aria-current={settingsOpen ? "page" : undefined}
                onPointerEnter={preloadSettings}
                onClick={onSettings}
              />
            </Tooltip>
          )}
        </span>
      </SidebarAccountRow>
      {signedIn ? (
        <UsagePopover
          anchor={stripShown ? usageStrip : accountRow}
          anchorToggles={stripShown}
          open={usageOpen}
          onOpenChange={setUsageOpen}
        />
      ) : null}
    </SidebarFootBox>
  );
}
