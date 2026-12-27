import { PRODUCT_TIP, type ProductTip } from "@repo/features/analytics";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { CHIEF_OF_STAFF_WORDS } from "@repo/features/words";
import {
  APP_COMMAND,
  APP_SHORTCUTS,
  type AppCommand,
  COMMAND_KEY,
  commandKeyNow,
  commandKeys,
  type KeyedCommand,
  shortcutAccelerator,
  shortcutGlyphs,
} from "@repo/settings/shortcuts";
import { Shortcut } from "@repo/ui";
import type { ReactNode } from "react";
import { IosAppQrCode } from "../ios-app-qr-code.js";
import { TIP, type Tip } from "./tip-schedule.js";

export const TIP_ACTION = {
  WORKING_STYLE: "working-style",
  AUTOMATIONS: "automations",
  SLACK: "slack",
  IOS_APP: "ios-app",
} as const;

export type TipActionKind = (typeof TIP_ACTION)[keyof typeof TIP_ACTION];

export interface TipWords {
  readonly title: () => ReactNode;
  readonly line: () => string;
  readonly body?: () => ReactNode;
  readonly action?: { readonly label: string; readonly kind: TipActionKind };
}

function chordWords(command: KeyedCommand): string {
  const glyphs = shortcutGlyphs(shortcutAccelerator(APP_SHORTCUTS[command].chord));

  return glyphs.join(commandKeyNow() === COMMAND_KEY.CONTROL ? "+" : "");
}

function keyWords(command: KeyedCommand): string {
  return shortcutGlyphs(shortcutAccelerator(APP_SHORTCUTS[command].chord)).join("");
}

export const TIP_WORDS: Readonly<Record<Tip, TipWords>> = {
  [TIP.COMMAND_PALETTE]: {
    title: () => (
      <>
        Go anywhere with <Shortcut keys={commandKeys(APP_COMMAND.COMMAND_PALETTE)} spoken />
      </>
    ),
    line: () => "Jump to any task, agent, page, or setting.",
  },
  [TIP.CHIEF_OF_STAFF]: {
    title: () => CHIEF_OF_STAFF_WORDS.MESSAGE,
    line: () => `Press ${chordWords(APP_COMMAND.NEW_TASK)} from anywhere to hand it new work.`,
  },
  [TIP.INBOX_KEYS]: {
    title: () => "Inbox keyboard shortcuts",
    line: () =>
      `${keyWords(APP_COMMAND.NEXT_INBOX_ITEM)} and ${keyWords(APP_COMMAND.PREVIOUS_INBOX_ITEM)} move, ${keyWords(APP_COMMAND.RESOLVE)} resolves, ${keyWords(APP_COMMAND.REMIND_ME)} saves for later.`,
  },
  [TIP.MENTIONS]: {
    title: () => "@ mention anything",
    line: () => "Type @ for a task, agent, Manager, page, or file.",
  },
  [TIP.WORKING_STYLE]: {
    title: () => "Pick a working style",
    line: () => "Choose how far Managers go before checking with you.",
    action: { label: "Choose a style", kind: TIP_ACTION.WORKING_STYLE },
  },
  [TIP.AUTOMATIONS]: {
    title: () => "Put work on a schedule",
    line: () => "Start agents on a timer, or when GitHub or Linear fires.",
    action: { label: "Open Automations", kind: TIP_ACTION.AUTOMATIONS },
  },
  [TIP.SLACK_MANAGERS]: {
    title: () => "Managers in Slack",
    line: () => "Connect a Manager to Slack and tag it in any thread.",
    action: { label: "Connect Slack", kind: TIP_ACTION.SLACK },
  },
  [TIP.IPHONE]: {
    title: () => `${PRODUCT_NAME} on your iPhone`,
    line: () => "Catch up and answer agents from the iOS app.",
    body: () => <IosAppQrCode />,
    action: { label: "Open TestFlight", kind: TIP_ACTION.IOS_APP },
  },
};

export const TIP_COMMANDS: Readonly<Partial<Record<Tip, readonly AppCommand[]>>> = {
  [TIP.COMMAND_PALETTE]: [APP_COMMAND.COMMAND_PALETTE],
  [TIP.CHIEF_OF_STAFF]: [APP_COMMAND.NEW_TASK],
  [TIP.INBOX_KEYS]: [
    APP_COMMAND.NEXT_INBOX_ITEM,
    APP_COMMAND.PREVIOUS_INBOX_ITEM,
    APP_COMMAND.RESOLVE,
    APP_COMMAND.REMIND_ME,
  ],
};

export const PRODUCT_TIP_OF: Readonly<Record<Tip, ProductTip>> = {
  [TIP.COMMAND_PALETTE]: PRODUCT_TIP.COMMAND_PALETTE,
  [TIP.CHIEF_OF_STAFF]: PRODUCT_TIP.CHIEF_OF_STAFF,
  [TIP.INBOX_KEYS]: PRODUCT_TIP.INBOX_KEYS,
  [TIP.MENTIONS]: PRODUCT_TIP.MENTIONS,
  [TIP.WORKING_STYLE]: PRODUCT_TIP.WORKING_STYLE,
  [TIP.AUTOMATIONS]: PRODUCT_TIP.AUTOMATIONS,
  [TIP.SLACK_MANAGERS]: PRODUCT_TIP.SLACK_MANAGERS,
  [TIP.IPHONE]: PRODUCT_TIP.IPHONE,
};
