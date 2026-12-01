// split-route.ts -- a tab's selection kept in its root route, so a link, a notification, or a fold lands on the item beside its list or pushed over it, as the window allows.

import { iosRouteOnTab, iosRouteTab } from "@repo/features/ios-app-links";
import { useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";
import {
  type NativeStackNavigationProp,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { showPickedPage } from "./split-columns.js";
import { useOwnTab } from "./tab-route.js";

/** A tab whose root stands a split view in a regular window, by its root route. */
export const SPLIT_TAB = {
  INBOX: "/inbox",
  TASKS: "/tasks",
} as const;

export type SplitTab = (typeof SPLIT_TAB)[keyof typeof SPLIT_TAB];

/** The route param an item pushed from a list its tab's root does not hold carries, such as a thread opened from an agent's own Inbox, so it stays a page over that list rather than handing itself to the root's split view, which would pop the list and the pages under it. */
export const STAYS_PAGE = { PARAM: "stays", PAGE: "page" } as const;

/** An item's pushed route on its own tab's stack. */
function itemRoute(tab: SplitTab, id: string): string {
  return iosRouteOnTab(`${tab}/${encodeURIComponent(id)}`, undefined);
}

/** Each tab's item as its root last selected it, beside its list. */
const picked = new Map<SplitTab, string>();

/** Who hears a tab's pick change, such as an iPad's sidebar, which stands the picked task selected. */
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function told(): void {
  for (const listener of listeners) listener();
}

/**
 * Each tab's item its root stands on by itself, no reader having picked it,
 * as an iPad's Tasks opens on its most recent task: it stands selected but
 * reads nothing (`useLanded`) for as long as it is the tab's pick, and goes
 * once the reader picks it again, a link hands it to the tab, or the tab's
 * pick moves off it.
 */
const landings = new Map<SplitTab, string>();

/** Lets a tab's landing go, telling whoever hears it. */
function letLandingGo(tab: SplitTab): void {
  if (landings.delete(tab)) told();
}

/** Lets a tab's landing go where it is the item the reader just chose, a pick of the very item it lands on or a link handed to it. */
function chosen(tab: SplitTab, id: string): void {
  if (landings.get(tab) === id) letLandingGo(tab);
}

/** Keeps the item a tab's root just picked by itself as its landing (`landings`). Note that it is kept after the root's own pick, which lets the landing before it go. */
export function landOn(tab: SplitTab, id: string): void {
  landings.set(tab, id);
  told();
}

/** The item a tab's root stands on by itself (`landOn`); none once the reader chose it or the tab's pick moved off it. */
export function useLanded(tab: SplitTab): string | undefined {
  return useSyncExternalStore(subscribe, () => landings.get(tab));
}

/**
 * Keeps a tab's pick, or lets it go, telling whoever hears it. Note that a
 * landing goes as the pick moves off it, only once the new pick lands,
 * because a landing let go while it still stood selected read it, as a pick
 * under a page pushed over the root lands only once the pop has ended.
 */
function keepPick(tab: SplitTab, id: string | undefined): void {
  const landing = landings.get(tab);

  if (landing !== undefined && landing !== id) landings.delete(tab);

  if (picked.get(tab) === id) {
    if (landing !== landings.get(tab)) told();

    return;
  }

  if (id === undefined) picked.delete(tab);
  else picked.set(tab, id);

  told();
}

/** Each place's root's own pick while it stands, which an iPad's list column hands its picks to. */
const rootPicks = new Map<SplitTab, (id: string) => void>();

/**
 * How an iPad's list column picks a row of its place: through the place's
 * root, standing in the last column, as a tap on the root's own list would
 * pick it (`useSplitSelection`), so the root selects it beside the list,
 * going back to the root first where a page stands pushed over it, and the
 * page is brought forward where the window stands upright. Note that the
 * pick goes through the root's own navigation rather than the router's,
 * because the column stands outside every route, and the router's
 * `setParams` from there never reached the root's param (vjnatc2's inbox
 * and keep lanes). Where the root stands nowhere yet, the place is opened
 * on the row.
 */
export function usePickInPlace(tab: SplitTab): (id: string) => void {
  const router = useRouter();

  return useCallback(
    (id) => {
      const pick = rootPicks.get(tab);

      // Note that a reader's pick of the item the root landed on lets the landing go, so a tap on the landed row reads it (`RowFrame`'s own tap on the sidebar's selected row); a pick of another lets it go only once it lands (`keepPick`).
      chosen(tab, id);

      if (pick !== undefined) return pick(id);

      keepPick(tab, id);
      router.navigate({ pathname: tab, params: { selected: id } });
      showPickedPage();
    },
    [router, tab],
  );
}

/** The item a tab's root last picked beside its list, as an iPad's sidebar stands it selected; none while its whole list stands. */
export function useSplitPicked(tab: SplitTab): string | undefined {
  return useSyncExternalStore(subscribe, () => picked.get(tab));
}

/** A tab root's own navigation, whose stack tells when its transition in ends and whose params hold its selection. */
type RootNavigation = NativeStackNavigationProp<
  Record<string, { selected?: string | undefined } | undefined>
>;

/**
 * Lets a tab's selection go from its root, the route's and the pick kept
 * beside it alike, its landing with it, so the root stands nothing picked
 * and a link naming the same item later selects it anew. Called from the
 * root's own screen, whose navigation holds the route's selection.
 */
export function useLetPickGo(tab: SplitTab): () => void {
  const navigation = useNavigation<RootNavigation>();

  return useCallback(() => {
    keepPick(tab, undefined);
    navigation.setParams({ selected: undefined });
  }, [navigation, tab]);
}

/** An item just picked from the list, and the selection the route held when it was. */
type HeldPick = { readonly id: string; readonly over: string | undefined };

type UseSplitSelectionResult = {
  readonly selected: string | undefined;
  readonly select: (id: string) => void;
};

/**
 * The item a tab's root has selected, kept in the root route's `selected`
 * param rather than in the screen's state, so a route that names an item can
 * hand it over. Note that a compact window pushes a selection a regular one
 * left, because folding the iPhone Duo with a thread open beside the list
 * should keep that thread open, now over the list. Note that a regular
 * window falls back on the item the tab last selected while the route names
 * none, because a page pushed over the tabs' split view and gone back from
 * (Back or a swipe) can hand the root back without its param, and the tab
 * should stand as it was left, as it does after a tab switch. A window
 * turning compact pushes that item too, as it pushes the param's, but only
 * from the tab in front, so a tab behind keeps its item until it is shown.
 * Note that a pick stands selected at once, until the route's own selection
 * moves, because the route answers a few renders later, which iPadOS 26
 * drew as most of a second; but for a pick under a page pushed over the
 * root, which stands selected once the pop has drawn the root again. A root
 * that stands nothing beside it in a regular window too (`pushed`), as an
 * iPad's Inbox feed, pushes what the route names as a compact window does,
 * so a thread a notification handed to the split view before the feed was
 * known to be on still opens.
 */
export function useSplitSelection(tab: SplitTab, pushed = false): UseSplitSelectionResult {
  const router = useRouter();
  const { selected } = useLocalSearchParams<{ selected?: string }>();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  // Whether the item stands beside the list, as a regular window's split view stands it, rather than pushed over it, as a compact window, or a root that stands nothing beside it (`pushed`), stands it.
  const beside = regular && !pushed;
  const navigation = useNavigation<RootNavigation>();
  const [held, hold] = useState<HeldPick | undefined>(undefined);
  // Note that the tab's last pick is read as it changes, so a pick let go (`useLetPickGo`) stands the root unselected at once.
  const kept = useSplitPicked(tab);
  const routed = selected ?? (beside ? kept : undefined);

  // Note that a moved route drops the hold outright, so a later return to the selection it was made over can't raise it again.
  useEffect(() => hold(undefined), [routed]);

  useEffect(() => {
    if (beside && selected !== undefined) keepPick(tab, selected);
  }, [beside, selected, tab]);

  // Note that the root hears its focus through an effect rather than reading it, because a read draws the root and its whole list again on every tab switch and every page pushed over it or popped.
  useFocusEffect(
    useCallback(() => {
      if (beside) return;

      // Note that the item shown beside the list may be the tab's last pick rather than the param, so a fold pushes that one.
      const shown = selected ?? picked.get(tab);

      if (shown === undefined) return;

      // Note that an item the root landed on by itself is never pushed, since no reader opened it, so the window stands its list instead, as it does with nothing picked.
      const landed = landings.get(tab) === shown;
      // Note that the item now stands pushed over the list, so the tab no longer holds it beside the list.
      keepPick(tab, undefined);

      if (selected !== undefined) router.setParams({ selected: undefined });

      if (!landed) router.push(itemRoute(tab, shown));
    }, [beside, selected, router, tab]),
  );

  const pick = (id: string) => {
    hold({ id, over: routed });
    keepPick(tab, id);
  };

  const select = (id: string) => {
    if (navigation.isFocused()) {
      pick(id);
      router.setParams({ selected: id });
    } else {
      // Note that a pick from an iPad's list column under a page pushed over the root goes back to the root, as Mail's message list replaces the message, because the list stands beside every page of its place; and that the item is picked only once the root's transition in has ended, because a detail swapped for the new item while the page still covered the split view crashed inside SwiftUI's own List as the pop drew it again.
      const stop = navigation.addListener("transitionEnd", (event) => {
        if (event.data.closing) return;
        stop();
        pick(id);
        navigation.setParams({ selected: id });
      });

      router.dismissTo({ pathname: tab });
    }

    showPickedPage();
  };

  // Note that the root's pick is kept for an iPad's list column as the root draws, its latest kept after each draw, and let go as it leaves, so a pick never reaches a root that is gone.
  useEffect(() => {
    rootPicks.set(tab, select);

    return () => {
      if (rootPicks.get(tab) === select) rootPicks.delete(tab);
    };
  });

  return { selected: held !== undefined && held.over === routed ? held.id : routed, select };
}

/**
 * Whether an item's pushed route stands aside for its tab's split view. In a
 * regular window it hands its item back to the tab's root, which selects it
 * beside the list, rather than covering the list with a page of its own, so
 * a link, a notification, an unfold, or a related task opened from a page
 * lands where a tap on the list would. Nothing is handed while `id` is none,
 * as while a task a link names by number is still found. Note that an item
 * pushed onto another tab's stack, as a compact window opens a thread's task
 * on the Inbox's, stays a page there once the window turns regular, as an
 * agent's page does, because that tab's root has no list to select it in.
 * Note that only the screen in front hands over, as `useSplitSelection`
 * pushes only from it, because the hand-off pops every page above the root:
 * an unfold under a page pushed over this one, or under a sheet, would close
 * them and drop their drafts. A screen behind hands over once it next comes
 * in front, and keeps drawing until it does.
 */
export function useHandToSplit(tab: SplitTab, id: string | undefined): boolean {
  const router = useRouter();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const own = useOwnTab();
  const handing = regular && (own === undefined || own === iosRouteTab(tab));

  // Note that the hand-off runs as a focus effect rather than on a read of focus, as the roots hear theirs (#9516), so a screen behind never redraws on a page pushed over it or popped.
  useFocusEffect(
    useCallback(() => {
      if (!handing || id === undefined) return;

      // Note that a link handed to the tab is the reader's open, so one naming the item the root landed on lets the landing go, as a pick of it does.
      chosen(tab, id);
      router.dismissTo({ pathname: tab, params: { selected: id } });
    }, [handing, router, tab, id]),
  );

  return handing;
}
