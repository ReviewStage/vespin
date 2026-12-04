import { searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  Button,
  ExternalIcon,
  MoreButton,
  moreLabel,
  SETTINGS_ROW_STATE,
  SettingsRow,
  SettingsRowMark,
  type SettingsRowState,
  SettingsRowStateLine,
  SettingsSavedMark,
  useMenu,
  VisuallyHidden,
} from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { ActionMenu } from "../desktop/action-menu.js";

export const PERMISSION_STANDING = {
  ALLOWED: "allowed",
  ASK: "ask",
  DENIED: "denied",
  UNKNOWN: "unknown",
} as const;

export type PermissionStanding = (typeof PERMISSION_STANDING)[keyof typeof PERMISSION_STANDING];

const STANDING_LINE = {
  [PERMISSION_STANDING.ALLOWED]: undefined,
  [PERMISSION_STANDING.ASK]: { words: "Not allowed.", state: SETTINGS_ROW_STATE.ATTENTION },
  [PERMISSION_STANDING.DENIED]: { words: "Not allowed.", state: SETTINGS_ROW_STATE.ATTENTION },
  [PERMISSION_STANDING.UNKNOWN]: { words: "Unknown.", state: SETTINGS_ROW_STATE.PLAIN },
} as const satisfies Record<
  PermissionStanding,
  { words: string; state: SettingsRowState } | undefined
>;

function PermissionMenu({
  thing,
  onOpenSettings,
}: {
  thing: string;
  onOpenSettings: () => void;
}): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <>
      <MoreButton thing={thing} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(thing)}
          menu={menu.drawn}
          groups={[
            [{ label: "Open System Settings", icon: <ExternalIcon />, onSelect: onOpenSettings }],
          ]}
          replayUnmasked
          onClose={menu.close}
        />
      )}
    </>
  );
}

function AllowButton({ onAllow }: { onAllow: () => Promise<void> | void }): React.JSX.Element {
  const asking = useAsyncAction(rejectionWords);

  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      busy={asking.running}
      busyLabel="Asking macOS"
      onClick={() => void asking.run(async () => await onAllow())}
    >
      Allow…
    </Button>
  );
}

function PermissionPress({
  standing,
  onAllow,
  onOpenSettings,
}: {
  standing: PermissionStanding;
  onAllow: (() => Promise<void> | void) | undefined;
  onOpenSettings: (() => void) | undefined;
}): React.JSX.Element | null {
  if (standing === PERMISSION_STANDING.UNKNOWN) {
    return null;
  }

  if (standing === PERMISSION_STANDING.ALLOWED) {
    return (
      <>
        <SettingsSavedMark />
        <VisuallyHidden>Allowed</VisuallyHidden>
      </>
    );
  }

  if (standing === PERMISSION_STANDING.ASK && onAllow !== undefined) {
    return <AllowButton onAllow={onAllow} />;
  }

  return onOpenSettings === undefined ? null : (
    <Button variant={BUTTON_VARIANT.OUTLINE} icon={<ExternalIcon />} onClick={onOpenSettings}>
      Open System Settings
    </Button>
  );
}

export function PermissionRow({
  icon,
  label,
  standing,
  purpose,
  anchor,
  error,
  onAllow,
  onOpenSettings,
}: {
  icon: React.JSX.Element;
  label: string;
  standing: PermissionStanding;
  purpose: string;
  anchor?: string | undefined;
  error?: ShownError | undefined;
  onAllow?: (() => Promise<void> | void) | undefined;
  onOpenSettings?: (() => void) | undefined;
}): React.JSX.Element {
  const line = STANDING_LINE[standing];
  const menued = standing === PERMISSION_STANDING.ALLOWED && onOpenSettings !== undefined;

  const row = (
    <SettingsRow
      leading={<SettingsRowMark>{icon}</SettingsRowMark>}
      label={label}
      description={
        line === undefined ? (
          purpose
        ) : (
          <>
            <SettingsRowStateLine state={line.state}>{line.words}</SettingsRowStateLine> {purpose}
          </>
        )
      }
      error={error}
      end={() => (menued ? <PermissionMenu thing={label} onOpenSettings={onOpenSettings} /> : null)}
    >
      {() => (
        <PermissionPress standing={standing} onAllow={onAllow} onOpenSettings={onOpenSettings} />
      )}
    </SettingsRow>
  );

  return anchor === undefined ? row : <div {...searchAnchorProps(anchor)}>{row}</div>;
}
