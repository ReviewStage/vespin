import { PRODUCT_NAME } from "./product-name.js";
import { PUSH_NOTIFY, type PushNotify } from "./push-device-wire.js";

export const PUSH_NOTIFY_CHOICES: readonly { readonly id: PushNotify; readonly label: string }[] = [
  { id: PUSH_NOTIFY.AWAY, label: "When I'm away" },
  { id: PUSH_NOTIFY.ALWAYS, label: "Always" },
  { id: PUSH_NOTIFY.NEVER, label: "Never" },
];

export const PUSH_NOTIFICATIONS_TITLE = "Notifications";

export const PUSH_NOTIFICATIONS_STATE = { ON: "On", OFF: "Off" } as const;

export const PUSH_NOTIFY_TITLE = "Notify me";

export function pushNotifyLabel(notify: PushNotify): string {
  return PUSH_NOTIFY_CHOICES.find((choice) => choice.id === notify)?.label ?? notify;
}

export const PUSH_NOTIFY_FOOTER = `When I'm away holds a notification while you're using ${PRODUCT_NAME} on a computer, and sends it if you step away with it still waiting.`;

export const PUSH_NOTIFY_REFUSED = "Notify me could not be changed. Try again.";
