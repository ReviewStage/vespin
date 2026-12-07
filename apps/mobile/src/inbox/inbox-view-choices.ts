import { FEED_VIEW, type FeedView } from "@repo/features/inbox-feed-model";
import {
  INBOX_SHOW,
  type InboxRun,
  type InboxShow,
  type InboxWhose,
  MINE,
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

const CHOICE_REFUSED = "Couldn't change what the Inbox shows.";

const DEVICE_KEPT = {
  SCOPE: deviceKept("inboxScope", Schema.Literals(Object.values(INBOX_SHOW))),
} as const;

const FEED_VIEW_KEPT = "inboxFeedList";

const keptFeedView = heldValue<FeedView | undefined>(
  Option.getOrUndefined(
    Schema.decodeUnknownOption(Schema.Literals(Object.values(FEED_VIEW)))(
      Settings.get(FEED_VIEW_KEPT),
    ),
  ),
);

type InboxChoice<Key extends ViewChoiceKey> = readonly [
  ViewChoiceValue<Key>,
  (next: ViewChoiceValue<Key>) => void,
];

function useInboxChoice<Key extends ViewChoiceKey>(
  key: Key,
  fallback: ViewChoiceValue<Key>,
): InboxChoice<Key> {
  const { value, choose } = useViewChoice(key, null, CHOICE_REFUSED);

  return [Option.getOrElse(value, () => fallback), choose];
}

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

export interface InboxScope {
  readonly show: InboxShow;
  readonly choose: (show: InboxShow) => void;
}

export function useInboxScope(): InboxScope {
  const [show, choose] = useMovedUpChoice(
    VIEW_CHOICE_KEY.INBOX_SHOW,
    DEVICE_KEPT.SCOPE,
    INBOX_SHOW.OPEN,
  );

  return { show, choose };
}

export interface InboxWhoseChoice {
  readonly whose: InboxWhose;
  readonly onWhose: (whose: InboxWhose) => void;
}

export function useInboxWhose(): InboxWhoseChoice {
  const [whose, onWhose] = useInboxChoice(VIEW_CHOICE_KEY.INBOX_WHOSE, MINE);

  return { whose, onWhose };
}

export interface InboxPinnedFirst {
  readonly pinnedFirst: boolean;
  readonly onPinnedFirst: (pinnedFirst: boolean) => void;
}

export function useInboxPinnedFirst(): InboxPinnedFirst {
  const [pinnedFirst, onPinnedFirst] = useInboxChoice(VIEW_CHOICE_KEY.INBOX_PINNED_FIRST, true);

  return { pinnedFirst, onPinnedFirst };
}

export interface InboxRunFolds {
  readonly folded: ReadonlySet<InboxRun>;
  readonly onFold: (run: InboxRun, shut: boolean) => void;
}

const FOLDED_RUNS = deviceFold(VIEW_CHOICE_KEY.INBOX_FOLDED_RUNS, "inboxFoldedRuns");

const NO_RUNS: readonly InboxRun[] = [];

export function useInboxRunFolds(): InboxRunFolds {
  const [runs, change] = useDeviceFold(FOLDED_RUNS, NO_RUNS);
  const folded = useMemo(() => new Set(runs), [runs]);

  const onFold = (run: InboxRun, shut: boolean) =>
    change((was) => foldsPressed(was, [{ id: run, on: shut }]));

  return { folded, onFold };
}

export interface FeedViewChoice {
  readonly view: FeedView;
  readonly chooseView: (view: FeedView) => void;
}

function chooseFeedView(view: FeedView): void {
  Settings.set({ [FEED_VIEW_KEPT]: view });
  keptFeedView.set(view);
}

export function useFeedView(): FeedViewChoice {
  const kept = useHeldValue(keptFeedView);

  return { view: kept ?? FEED_VIEW.INBOX, chooseView: chooseFeedView };
}
