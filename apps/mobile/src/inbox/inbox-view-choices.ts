/**
 * inbox-view-choices.ts -- what the Inbox lists and how, the account's own choices, so the phone's Inbox lists what the Mac's does and every choice outlives a relaunch, and which of its runs stand folded, this phone's own.
 *
 * The scope the Inbox shows, whom the items it lists are addressed to, and
 * whether its pinned tasks' items stand first are the account's view
 * choices the panel's Inbox keeps (`@repo/panel`'s `folded-groups.ts`),
 * read here through `../view-choices.ts`. A scope an earlier build kept in
 * this device's `NSUserDefaults` moves up to the account once
 * (`useDeviceKeptMovedUp`), and is drawn meanwhile. Which of those runs are
 * folded is kept on this phone (`../device-folds.ts`), starting once from
 * the account's where it kept them. Until a choice is made,
 * the Inbox shows Open, the reader's own items, the pinned tasks' first,
 * no run folded, as the panel's opens; the phone, which offers no Open
 * (`PHONE_INBOX_SCOPES`), shows All for it.
 */

import { FEED_LIST, type FeedList } from "@repo/features/inbox-feed-model";
import {
  INBOX_SHOW,
  type InboxRun,
  type InboxShow,
  type InboxWhose,
  MINE,
  phoneInboxShow,
} from "@repo/features/inbox-list-model";
import { foldsPressed } from "@repo/features/view-choice-folds";
import {
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useMemo } from "react";
import { Settings } from "react-native";
import { deviceFold, useDeviceFold } from "../device-folds.js";
import {
  type DeviceKept,
  deviceKept,
  useDeviceKeptMovedUp,
  useViewChoice,
} from "../view-choices.js";

/** What a choice that did not keep says in the failure notice. */
const CHOICE_REFUSED = "Couldn't change what the Inbox shows.";

/** Where an earlier build kept the scope in this device's defaults. */
const DEVICE_KEPT = {
  SCOPE: deviceKept("inboxScope", Schema.Literals(Object.values(INBOX_SHOW))),
} as const;

/** Where this phone keeps the list the feed's switch last showed, as the panel's window keeps its own (`app.inboxList`). */
const FEED_LIST_KEPT = "inboxFeedList";

/** The feed's list as this phone kept it, read once a launch: none where it kept none, or none this build knows. */
const keptFeedList = heldValue<FeedList | undefined>(
  Option.getOrUndefined(
    Schema.decodeUnknownOption(Schema.Literals(Object.values(FEED_LIST)))(
      Settings.get(FEED_LIST_KEPT),
    ),
  ),
);

/** One of the Inbox's choices as a screen draws it, and the press that keeps another. */
type InboxChoice<Key extends ViewChoiceKey> = readonly [
  ViewChoiceValue<Key>,
  (next: ViewChoiceValue<Key>) => void,
];

/** The account's choice of `key`, `fallback` where it keeps none, and the press that keeps another. */
function useInboxChoice<Key extends ViewChoiceKey>(
  key: Key,
  fallback: ViewChoiceValue<Key>,
): InboxChoice<Key> {
  const { value, choose } = useViewChoice(key, null, CHOICE_REFUSED);

  return [Option.getOrElse(value, () => fallback), choose];
}

/** The account's choice of `key`, the device's earlier copy while it moves up, else `fallback`, and the press that keeps another. */
function useMovedUpChoice<Key extends ViewChoiceKey>(
  key: Key,
  kept: DeviceKept<ViewChoiceValue<Key>>,
  fallback: ViewChoiceValue<Key>,
): InboxChoice<Key> {
  const choice = useViewChoice(key, null, CHOICE_REFUSED);
  const left = useHeldValue(kept.left);

  useDeviceKeptMovedUp(choice, kept);

  return [Option.getOrElse(choice.value, () => left ?? fallback), choice.choose];
}

/** The scope the Inbox shows, and the press that shows another. */
export interface InboxScope {
  readonly show: InboxShow;
  readonly choose: (show: InboxShow) => void;
}

/** The Inbox's scope, the account's as the phone shows it (`phoneInboxShow`), and the press that keeps another. */
export function useInboxScope(): InboxScope {
  const [show, choose] = useMovedUpChoice(
    VIEW_CHOICE_KEY.INBOX_SHOW,
    DEVICE_KEPT.SCOPE,
    INBOX_SHOW.OPEN,
  );

  // Note that the account's Open is read as All here, never written back, so the Mac keeps showing Open until the phone's reader picks a segment.
  return { show: phoneInboxShow(show), choose };
}

/** Whom the items the Inbox lists are addressed to, and the press that names another. */
export interface InboxWhoseChoice {
  readonly whose: InboxWhose;
  readonly onWhose: (whose: InboxWhose) => void;
}

/** Whom the Inbox's items are addressed to, the account's, the reader until another is named. */
export function useInboxWhose(): InboxWhoseChoice {
  const [whose, onWhose] = useInboxChoice(VIEW_CHOICE_KEY.INBOX_WHOSE, MINE);

  return { whose, onWhose };
}

/** Whether the Inbox's pinned tasks' items stand first, and the press that turns it. */
export interface InboxPinnedFirst {
  readonly pinnedFirst: boolean;
  readonly onPinnedFirst: (pinnedFirst: boolean) => void;
}

/** Whether the pinned tasks' items stand first, the account's, on until turned off. */
export function useInboxPinnedFirst(): InboxPinnedFirst {
  const [pinnedFirst, onPinnedFirst] = useInboxChoice(VIEW_CHOICE_KEY.INBOX_PINNED_FIRST, true);

  return { pinnedFirst, onPinnedFirst };
}

/** The runs folded, and the press that folds a run or opens it. */
export interface InboxRunFolds {
  readonly folded: ReadonlySet<InboxRun>;
  readonly onFold: (run: InboxRun, shut: boolean) => void;
}

/** Where this phone keeps the runs folded, the name an earlier build kept them under before the account kept them, so a phone that never moved them up keeps them. */
const FOLDED_RUNS = deviceFold(VIEW_CHOICE_KEY.INBOX_FOLDED_RUNS, "inboxFoldedRuns");

/** No run folded. */
const NO_RUNS: readonly InboxRun[] = [];

/** The Inbox's folded runs, this phone's, and the door that folds one or opens it. */
export function useInboxRunFolds(): InboxRunFolds {
  const [runs, change] = useDeviceFold(FOLDED_RUNS, NO_RUNS);
  const folded = useMemo(() => new Set(runs), [runs]);

  const onFold = (run: InboxRun, shut: boolean) =>
    change((was) => foldsPressed(was, [{ id: run, on: shut }]));

  return { folded, onFold };
}

/** What the Inbox feed lists, and the press that lists another. */
export interface FeedListChoice {
  readonly list: FeedList;
  readonly chooseList: (list: FeedList) => void;
}

/** The feed's list, this phone's own and Needs you until another is chosen, kept for the next launch and drawn at once on every screen reading it. */
export function useFeedList(): FeedListChoice {
  const kept = useHeldValue(keptFeedList);

  const chooseList = (list: FeedList) => {
    Settings.set({ [FEED_LIST_KEPT]: list });
    keptFeedList.set(list);
  };

  return { list: kept ?? FEED_LIST.NEEDS_YOU, chooseList };
}
