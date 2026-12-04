import { changeSignal, GLYPH, PermissionAsk } from "@repo/ui-native";
import { Predicate } from "effect";
import { useSyncExternalStore } from "react";
import { Settings } from "react-native";
import {
  NOTIFICATION_STANDING,
  NOTIFICATION_WORDS,
  useNotificationPermission,
} from "./notification-permission.js";
import { useFixtureRun } from "./push-device.js";

const DISMISSED_KEY = "notificationAskDismissed";

const ASK_WORDS = {
  [NOTIFICATION_STANDING.UNASKED]: {
    title: "Know when an agent needs you",
    line: "Get a notification when an agent asks you something or a run fails.",
    act: NOTIFICATION_WORDS.TURN_ON,
  },
  [NOTIFICATION_STANDING.REFUSED]: {
    title: NOTIFICATION_WORDS.OFF,
    line: "Turn them on in Settings to hear when an agent needs you.",
    act: NOTIFICATION_WORDS.OPEN_SETTINGS,
  },
} as const;

function keptDismissal(): string | undefined {
  const kept: unknown = Settings.get(DISMISSED_KEY);

  return Predicate.isString(kept) ? kept : undefined;
}

const dismissals = changeSignal();

function watchDismissal(listener: () => void): () => void {
  const stop = dismissals.subscribe(listener);
  const watching = Settings.watchKeys([DISMISSED_KEY], listener);

  return () => {
    stop();
    Settings.clearWatch(watching);
  };
}

function dismiss(standing: string): void {
  Settings.set({ [DISMISSED_KEY]: standing });
  dismissals.tell();
}

export function useNotificationAsked() {
  const fixture = useFixtureRun();
  const { standing, allow } = useNotificationPermission();
  const dismissed = useSyncExternalStore(watchDismissal, keptDismissal);

  if (fixture || standing === undefined || standing === NOTIFICATION_STANDING.ALLOWED) {
    return undefined;
  }

  if (dismissed === standing) return undefined;

  return { standing, allow };
}

type Asked = ReturnType<typeof useNotificationAsked>;

export function NotificationAskCard({ asked }: { readonly asked: Asked }) {
  if (asked === undefined) return null;

  const { standing, allow } = asked;
  const words = ASK_WORDS[standing];

  return (
    <PermissionAsk
      glyph={GLYPH.NOTIFICATIONS}
      title={words.title}
      line={words.line}
      act={words.act}
      onAct={allow}
      dismiss={NOTIFICATION_WORDS.NOT_NOW}
      onDismiss={() => dismiss(standing)}
    />
  );
}

export function NotificationAsk() {
  return <NotificationAskCard asked={useNotificationAsked()} />;
}
