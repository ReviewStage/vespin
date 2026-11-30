/**
 * inbox-prototype.tsx -- PROTOTYPE (agent/prototype-inbox-ergonomics, never merged): the Inbox feed's ergonomics options, switchable in one preview.
 *
 * Dean asked to cut the Inbox's noise: filter to what needs him, make the
 * cards that need him stand out, and triage faster. This module holds the
 * options the feed (`inbox-feed.tsx`) draws under, a floating switcher to
 * flip them, the caught-up empty state, and the keyboard's shortcut sheet.
 * Each option is kept in the address (`?proto-filter=…&proto-tint=…`), so a
 * link opens on one option and a screenshot is one address.
 */

import { APP_COMMAND, APP_SHORTCUTS, SHORTCUT_KEY } from "@repo/settings/shortcuts";
import {
  Button,
  BUTTON_SIZE,
  Card,
  CARD_LOOK,
  CARD_PADDING,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  DIALOG_SIZE,
  Dialog,
  EmptyState,
  IconButton,
  LabeledSwitch,
  SETTINGS_ROW_DENSITY,
  SettingsRow,
  SettingsSection,
  Shortcut,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { FEED_CARD_TINT, type FeedCardTint } from "@repo/ui";
import { CheckCheckIcon, KeyboardIcon, XIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

/** How the feed's head narrows it: main's Unreads alone, a Needs you · Unread · All switch in its place, or a Needs you toggle beside Unreads. */
export const PROTO_FILTER = {
  MAIN: "main",
  SWITCH: "switch",
  TOGGLE: "toggle",
} as const;

export type ProtoFilter = (typeof PROTO_FILTER)[keyof typeof PROTO_FILTER];

/** What the feed lists. */
export const FEED_LIST = {
  NEEDS_YOU: "needs-you",
  UNREAD: "unread",
  ALL: "all",
} as const;

export type FeedList = (typeof FEED_LIST)[keyof typeof FEED_LIST];

/** The theme the preview draws in. */
const PROTO_THEME = {
  LIGHT: "light",
  DARK: "dark",
} as const;

type ProtoTheme = (typeof PROTO_THEME)[keyof typeof PROTO_THEME];

/** Every option the preview flips. */
export interface ProtoOptions {
  readonly filter: ProtoFilter;
  readonly tint: FeedCardTint;
  readonly keys: boolean;
  readonly caughtUp: boolean;
  readonly theme: ProtoTheme;
  readonly panel: boolean;
}

/** The address's parameter for each option. */
const PARAM = {
  filter: "proto-filter",
  tint: "proto-tint",
  keys: "proto-keys",
  caughtUp: "proto-caught-up",
  theme: "proto-theme",
  panel: "proto-panel",
} as const satisfies Record<keyof ProtoOptions, string>;

/** What the preview says. */
export const PROTO_WORDS = {
  TITLE: "Inbox prototype",
  FILTER: "Filter",
  TINT: "Needs-you tint",
  THEME: "Theme",
  KEYS: "Keyboard triage (J K E U R ?)",
  CAUGHT_UP: "Preview “all caught up”",
  HIDE: "Hide prototype options",
  SHOW: "Prototype options",
  NEEDS_YOU: "Needs you",
  UNREAD: "Unread",
  UNREADS: "Unreads",
  ALL: "All",
  CAUGHT_UP_TITLE: "You're all caught up",
  CAUGHT_UP_LINE: "Nothing is waiting on you.",
  SHOW_UNREAD: "Show unread",
  SHOW_ALL: "Show all",
  SHEET: "Inbox shortcuts",
  DONE: "Done",
  SHOW_SHORTCUTS: "Show shortcuts",
  REPLY: "Reply",
  RESOLVE: "Resolve and go to next",
} as const;

function oneOf<Value extends string>(
  values: Record<string, Value>,
  raw: string | null,
  fallback: Value,
): Value {
  return Object.values(values).find((value) => value === raw) ?? fallback;
}

function readOptions(): ProtoOptions {
  const search = new URLSearchParams(typeof location === "undefined" ? "" : location.search);

  return {
    filter: oneOf(PROTO_FILTER, search.get(PARAM.filter), PROTO_FILTER.SWITCH),
    tint: oneOf(FEED_CARD_TINT, search.get(PARAM.tint), FEED_CARD_TINT.RAIL),
    keys: search.get(PARAM.keys) !== "0",
    caughtUp: search.get(PARAM.caughtUp) === "1",
    theme: oneOf(PROTO_THEME, search.get(PARAM.theme), PROTO_THEME.LIGHT),
    panel: search.get(PARAM.panel) !== "0",
  };
}

let options = readOptions();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

/** Sets options, kept in the address so a reload or a shared link opens on them. */
export function setProtoOptions(next: Partial<ProtoOptions>): void {
  options = { ...options, ...next };
  const url = new URL(location.href);

  for (const [key, param] of Object.entries(PARAM)) {
    const value = options[key as keyof ProtoOptions];
    url.searchParams.set(param, typeof value === "boolean" ? (value ? "1" : "0") : value);
  }

  history.replaceState(history.state, "", url);

  for (const listener of listeners) listener();
}

export function useProtoOptions(): ProtoOptions {
  return useSyncExternalStore(
    subscribe,
    () => options,
    () => options,
  );
}

/** The list a filter opens on: Needs you where the head offers it, else everything. */
export function firstList(filter: ProtoFilter): FeedList {
  return filter === PROTO_FILTER.SWITCH ? FEED_LIST.NEEDS_YOU : FEED_LIST.ALL;
}

/** One labeled choice in the switcher. */
function SwitcherChoice<Value extends string>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: Value;
  items: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-ui-4">
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {label}
      </Text>
      <ChoiceBar
        label={label}
        items={items}
        value={value}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        size={CHOICE_BAR_SIZE.COMPACT}
        stretch
        onChange={onChange}
      />
    </div>
  );
}

/** The floating card that flips the options, over the feed's corner; folded to a glyph while hidden. */
export function ProtoSwitcher(): React.JSX.Element {
  const now = useProtoOptions();

  // The preview's theme is worn on the document's root, as the web app wears the account's.
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-ui-theme", now.theme);
  }, [now.theme]);

  if (!now.panel) {
    return (
      <div data-proto-switcher="" className="absolute left-ui-16 bottom-ui-16 z-10">
        <Card look={CARD_LOOK.RAISED} padding={CARD_PADDING.FLUSH}>
          <Button
            size={BUTTON_SIZE.COMPACT}
            icon={<KeyboardIcon />}
            onClick={() => setProtoOptions({ panel: true })}
          >
            {PROTO_WORDS.SHOW}
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div data-proto-switcher="" className="absolute left-ui-16 bottom-ui-16 z-10 w-[300px]">
      <Card look={CARD_LOOK.RAISED} padding={CARD_PADDING.REGULAR}>
        <div className="flex flex-col gap-ui-12">
          <div className="flex items-center justify-between">
            <Text variant={TEXT_VARIANT.LABEL}>{PROTO_WORDS.TITLE}</Text>
            <IconButton
              icon={<XIcon />}
              label={PROTO_WORDS.HIDE}
              size={BUTTON_SIZE.COMPACT}
              onClick={() => setProtoOptions({ panel: false })}
            />
          </div>
          <SwitcherChoice
            label={PROTO_WORDS.FILTER}
            value={now.filter}
            items={[
              { value: PROTO_FILTER.SWITCH, label: "A · Switch" },
              { value: PROTO_FILTER.TOGGLE, label: "B · Toggle" },
              { value: PROTO_FILTER.MAIN, label: "Main" },
            ]}
            onChange={(filter) => setProtoOptions({ filter })}
          />
          <SwitcherChoice
            label={PROTO_WORDS.TINT}
            value={now.tint}
            items={[
              { value: FEED_CARD_TINT.RAIL, label: "Rail" },
              { value: FEED_CARD_TINT.WASH, label: "Wash" },
              { value: FEED_CARD_TINT.NONE, label: "None" },
            ]}
            onChange={(tint) => setProtoOptions({ tint })}
          />
          <SwitcherChoice
            label={PROTO_WORDS.THEME}
            value={now.theme}
            items={[
              { value: PROTO_THEME.LIGHT, label: "Light" },
              { value: PROTO_THEME.DARK, label: "Dark" },
            ]}
            onChange={(theme) => setProtoOptions({ theme })}
          />
          <LabeledSwitch
            label={PROTO_WORDS.KEYS}
            checked={now.keys}
            onChange={(keys) => setProtoOptions({ keys })}
          />
          <LabeledSwitch
            label={PROTO_WORDS.CAUGHT_UP}
            checked={now.caughtUp}
            onChange={(caughtUp) => setProtoOptions({ caughtUp })}
          />
        </div>
      </Card>
    </div>
  );
}

/** Needs you, empty: the reader is caught up, with a way on to what is still unread, or to everything. */
export function CaughtUp({
  unread,
  onShow,
}: {
  unread: number;
  onShow: (list: FeedList) => void;
}): React.JSX.Element {
  return (
    <EmptyState
      icon={<CheckCheckIcon />}
      title={PROTO_WORDS.CAUGHT_UP_TITLE}
      replayUnmasked
      action={
        unread > 0
          ? { label: `${PROTO_WORDS.SHOW_UNREAD} (${unread})`, onClick: () => onShow(FEED_LIST.UNREAD) }
          : { label: PROTO_WORDS.SHOW_ALL, onClick: () => onShow(FEED_LIST.ALL) }
      }
    >
      {PROTO_WORDS.CAUGHT_UP_LINE}
    </EmptyState>
  );
}

/** The keys the feed answers, in the order the sheet lists them, each with the app's own chord where the command table has one. */
const FEED_KEYS = [
  { label: "Next card", chord: APP_SHORTCUTS[APP_COMMAND.NEXT_INBOX_ITEM].chord },
  { label: "Previous card", chord: APP_SHORTCUTS[APP_COMMAND.PREVIOUS_INBOX_ITEM].chord },
  { label: PROTO_WORDS.RESOLVE, chord: APP_SHORTCUTS[APP_COMMAND.RESOLVE].chord },
  { label: "Mark as read or unread", chord: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].chord },
  { label: PROTO_WORDS.REPLY, chord: APP_SHORTCUTS[APP_COMMAND.REPLY_TO_SELECTION].chord },
  { label: "Leave the reply box", chord: { key: SHORTCUT_KEY.ESCAPE, bare: true } },
  {
    label: PROTO_WORDS.SHOW_SHORTCUTS,
    chord: { key: SHORTCUT_KEY.SLASH, plain: true, shift: true },
  },
] as const;

/** The sheet `?` opens over the feed: every key it answers, drawn as Files changed's sheet draws its own. */
export function FeedKeysSheet({
  open,
  onDismiss,
}: {
  open: boolean;
  onDismiss: () => void;
}): React.JSX.Element {
  const done = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open={open}
      title={PROTO_WORDS.SHEET}
      size={DIALOG_SIZE.WIDE}
      replayUnmasked
      initialFocus={done}
      onDismiss={onDismiss}
      onKeyDown={(event) => {
        if (event.key !== "?") return;
        event.preventDefault();
        onDismiss();
      }}
      actions={
        <Button ref={done} onClick={onDismiss}>
          <ReplayUnmask>{PROTO_WORDS.DONE}</ReplayUnmask>
        </Button>
      }
    >
      <SettingsSection title="Cards">
        {FEED_KEYS.map((key) => (
          <SettingsRow key={key.label} density={SETTINGS_ROW_DENSITY.LIST} label={key.label}>
            {() => <Shortcut value chord={key.chord} spoken />}
          </SettingsRow>
        ))}
      </SettingsSection>
    </Dialog>
  );
}
