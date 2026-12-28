import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  APP_SETTING_DEFAULTS,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  HOST_CAPABILITY,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import { NOTIFICATIONS_STATUS, type NotificationsControl } from "@repo/settings/settings-controls";
import { IconButton, Reveal, SettingsSection, Tooltip, usePhoneSettingsRows } from "@repo/ui";
import { PlayIcon } from "@repo/ui/icons";
import { appPlatform } from "../app-platform.js";
import { playCompletionSound } from "../completion-sound.js";
import { NotificationsOff } from "./notifications-off.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { useYourSounds } from "./your-sounds.js";

const PLAY = {
  [APP_SETTING_SCHEMA.completionSound.field]: "Play the sound for replies and updates",
  [APP_SETTING_SCHEMA.askSound.field]: "Play the sound for something that needs you",
} as const;

const NOTIFICATIONS_OFF_WORDS = {
  packaged: `Notifications are off for ${PRODUCT_NAME} in macOS.`,
  development: "Notifications are off for Electron, the dev build, in macOS.",
  browser: "Your browser is blocking notifications. Allow them in this site's settings.",
  unasked: "Allow notifications in this browser to see them.",
} as const;

export function SoundsSection({
  view,
  notifications,
}: {
  view: SettingsRowsInput;
  notifications: NotificationsControl;
}): React.JSX.Element {
  const chosen = {
    [APP_SETTING_SCHEMA.completionSound.field]:
      view.settings.completionSound ?? APP_SETTING_DEFAULTS.completionSound,
    [APP_SETTING_SCHEMA.askSound.field]: view.settings.askSound ?? APP_SETTING_DEFAULTS.askSound,
  };

  const clips = useYourSounds(view);
  const phone = usePhoneSettingsRows();

  const actions = (field: AppSettingField) =>
    field === APP_SETTING_SCHEMA.completionSound.field ||
    field === APP_SETTING_SCHEMA.askSound.field ? (
      <>
        <Tooltip label={PLAY[field]} fixedCopy>
          <IconButton
            icon={<PlayIcon />}
            label={PLAY[field]}
            onClick={() => playCompletionSound(chosen[field])}
          />
        </Tooltip>
        {clips.upload(field)}
      </>
    ) : undefined;

  const menusWithPlay = (field: AppSettingField) => {
    const menu = clips.menus(field);

    if (
      menu === undefined ||
      (field !== APP_SETTING_SCHEMA.completionSound.field &&
        field !== APP_SETTING_SCHEMA.askSound.field)
    ) {
      return menu;
    }

    const play = {
      id: "play",
      label: "Play",
      icon: <PlayIcon />,
      onPress: () => playCompletionSound(chosen[field]),
    };

    return { ...menu, foot: [play, ...(menu.foot ?? [])] };
  };

  const ask = () => appPlatform().askForNotifications?.();

  const onTurned = (field: AppSettingField, enabled: boolean) => {
    if (field === APP_SETTING_SCHEMA.turnNotifications.field && enabled) ask();
  };

  const notifying = view.settings.turnNotifications ?? APP_SETTING_DEFAULTS.turnNotifications;
  const onMac = view.capabilities.includes(HOST_CAPABILITY.DESKTOP_APP);

  return (
    <>
      <SettingsSection {...settingsSectionHead(SECTION.NOTIFICATIONS)}>
        <SchemaSettingRows
          page={SCHEMA_SETTINGS_PAGE.PREFERENCES}
          section={SETTING_SECTION.NOTIFICATIONS}
          view={view}
          actions={phone ? undefined : actions}
          menus={phone ? menusWithPlay : clips.menus}
          onTurned={onTurned}
        />
        {clips.drawn}
        <Reveal shown={notifying && notifications.status === NOTIFICATIONS_STATUS.OFF}>
          {onMac ? (
            <NotificationsOff
              words={
                notifications.packaged
                  ? NOTIFICATIONS_OFF_WORDS.packaged
                  : NOTIFICATIONS_OFF_WORDS.development
              }
              onOpenSettings={notifications.onOpenSettings}
            />
          ) : (
            <NotificationsOff words={NOTIFICATIONS_OFF_WORDS.browser} />
          )}
        </Reveal>
        <Reveal
          shown={notifying && !onMac && notifications.status === NOTIFICATIONS_STATUS.UNKNOWN}
        >
          <NotificationsOff words={NOTIFICATIONS_OFF_WORDS.unasked} onAllow={ask} />
        </Reveal>
      </SettingsSection>
      {clips.list}
    </>
  );
}
