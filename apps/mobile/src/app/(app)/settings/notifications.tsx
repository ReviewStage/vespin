import {
  PUSH_NOTIFICATIONS_STATE,
  PUSH_NOTIFY_CHOICES,
  PUSH_NOTIFY_FOOTER,
  PUSH_NOTIFY_TITLE,
} from "@repo/features/push-device-model";
import {
  ActionRow,
  ListSection,
  PickRows,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ValueRow,
} from "@repo/ui-native";
import {
  NOTIFICATION_STANDING,
  NOTIFICATION_WORDS,
  openNotificationSettings,
  useNotificationPermission,
} from "../../../notification-permission.js";
import {
  isPushNotify,
  notificationsAllowed,
  useFixtureRun,
  usePushDeviceKey,
  usePushDeviceStanding,
} from "../../../push-device.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const NOTIFICATIONS_LABEL = "Notifications";

const NOTIFICATIONS_OFF = `${NOTIFICATION_WORDS.OFF}.`;

const NOTIFICATION_STEP = {
  [NOTIFICATION_STANDING.REFUSED]: NOTIFICATION_WORDS.OPEN_SETTINGS,
  [NOTIFICATION_STANDING.UNASKED]: NOTIFICATION_WORDS.TURN_ON,
} as const;

export default function NotificationsScreen() {
  const notifications = useNotificationPermission();
  const device = usePushDeviceKey();
  const push = usePushDeviceStanding(device);
  const fixture = useFixtureRun();
  const allowed = notificationsAllowed(fixture, notifications.standing);

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        {allowed ? (
          <ListSection>
            <ValueRow label={NOTIFICATIONS_LABEL} value={PUSH_NOTIFICATIONS_STATE.ON} />
          </ListSection>
        ) : notifications.standing === NOTIFICATION_STANDING.REFUSED ? (
          <ListSection footer={NOTIFICATIONS_OFF}>
            <PushRow
              label={NOTIFICATION_STEP[notifications.standing]}
              goes={PUSH_ROW_GOES.OUT}
              onPress={notifications.allow}
            />
          </ListSection>
        ) : notifications.standing === NOTIFICATION_STANDING.UNASKED ? (
          <ListSection>
            <ActionRow
              label={NOTIFICATION_STEP[notifications.standing]}
              onPress={notifications.allow}
            />
          </ListSection>
        ) : null}
        {!allowed || push.standing === undefined ? null : (
          <ListSection title={PUSH_NOTIFY_TITLE} footer={PUSH_NOTIFY_FOOTER}>
            <PickRows
              options={PUSH_NOTIFY_CHOICES}
              picked={push.standing.notify}
              onPick={(id) => {
                if (isPushNotify(id)) push.choose(id);
              }}
            />
          </ListSection>
        )}
        {allowed ? (
          <ListSection>
            <PushRow
              label="Open iOS notification settings"
              goes={PUSH_ROW_GOES.OUT}
              onPress={openNotificationSettings}
            />
          </ListSection>
        ) : null}
      </SettingsForm>
    </Screen>
  );
}
