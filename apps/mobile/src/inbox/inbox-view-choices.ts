import {
  INBOX_SHOW,
  type InboxRun,
  type InboxShow,
  type InboxWhose,
  MINE,
} from "@repo/features/inbox-list-model";
import {
  ACTIVITY_SCOPE,
  ACTIVITY_SCOPE_ORDER,
  type ActivityScope,
} from "@repo/features/ios-place-words";
import { foldsPressed } from "@repo/features/view-choice-folds";
import {
  VIEW_CHOICE_KEY,
  type ViewChoiceKey,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo } from "react";
import { deviceFold, useDeviceFold } from "../device-folds.js";
import {
  type DeviceKept,
  deviceKept,
  useDeviceKeptMovedUp,
  useViewChoice,
} from "../view-choices.js";

const CHOICE_REFUSED = "Couldn't change what the Inbox shows.";

export const ACTIVITY_SCOPE_PARAM = "scope";

const ACTIVITY_SCOPE_HELD = heldValue<ActivityScope>(ACTIVITY_SCOPE.NEEDS_YOU);

const DEVICE_KEPT = {
  SCOPE: deviceKept("inboxScope", Schema.Literals(Object.values(INBOX_SHOW))),
} as const;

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

export interface ActivityChoice {
  readonly scope: ActivityScope;
  readonly choose: (scope: ActivityScope) => void;
}

export function useActivityScope(): ActivityChoice {
  const router = useRouter();

  const { [ACTIVITY_SCOPE_PARAM]: asked } = useLocalSearchParams<{
    [ACTIVITY_SCOPE_PARAM]?: string;
  }>();

  const named = ACTIVITY_SCOPE_ORDER.find((each) => each === asked);
  const held = useHeldValue(ACTIVITY_SCOPE_HELD);

  useEffect(() => {
    if (asked === undefined) return;

    if (named !== undefined) ACTIVITY_SCOPE_HELD.set(named);

    router.setParams({ [ACTIVITY_SCOPE_PARAM]: undefined });
  }, [asked, named, router]);

  return useMemo(() => ({ scope: named ?? held, choose: ACTIVITY_SCOPE_HELD.set }), [named, held]);
}
