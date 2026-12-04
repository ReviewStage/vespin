import {
  BUTTON_VARIANT,
  Button,
  ExternalIcon,
  SETTINGS_ROW_STATE,
  SettingsRow,
  SettingsRowStateLine,
} from "@repo/ui";

export function NotificationsOff({
  words,
  onOpenSettings,
  onAllow,
}: {
  words: string;
  onOpenSettings?: (() => void) | undefined;
  onAllow?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <SettingsRow
      label={null}
      description={
        <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>{words}</SettingsRowStateLine>
      }
    >
      {() =>
        onAllow !== undefined ? (
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onAllow}>
            Allow notifications
          </Button>
        ) : onOpenSettings !== undefined ? (
          <Button variant={BUTTON_VARIANT.OUTLINE} icon={<ExternalIcon />} onClick={onOpenSettings}>
            Open System Settings
          </Button>
        ) : null
      }
    </SettingsRow>
  );
}
