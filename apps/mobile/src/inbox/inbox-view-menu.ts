import { selectInboxView, selectShownInboxViews } from "@repo/host/app-state-reads";
import { INBOX_VIEW, type InboxView } from "@repo/settings/inbox-view";
import { type BarMenu, GLYPH, type Glyph } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

export const IOS_INBOX_VIEWS = [
  INBOX_VIEW.FEED,
  INBOX_VIEW.PRIORITY,
  INBOX_VIEW.FOCUS,
] as const satisfies readonly InboxView[];

type IosInboxView = (typeof IOS_INBOX_VIEWS)[number];

const FEED_ALONE: readonly IosInboxView[] = [INBOX_VIEW.FEED];

function drawnOnIos(view: InboxView): view is IosInboxView {
  return IOS_INBOX_VIEWS.some((each) => each === view);
}

const INBOX_VIEW_MENU_LABEL = "Inbox view";

const INBOX_VIEW_FACE = {
  [INBOX_VIEW.FEED]: { label: "Feed", symbol: GLYPH.ACTIVITY },
  [INBOX_VIEW.PRIORITY]: { label: "Priority", symbol: GLYPH.GOAL },
  [INBOX_VIEW.FOCUS]: { label: "Focus", symbol: GLYPH.STACK },
} as const satisfies Record<IosInboxView, { readonly label: string; readonly symbol: Glyph }>;

export interface InboxViewChoice {
  readonly view: IosInboxView;
  readonly shown: readonly IosInboxView[];
  readonly choose: (view: IosInboxView) => void;
}

export function useInboxViewChoice(): InboxViewChoice {
  const stored = useQuery({ ...appStateQuery, select: selectInboxView }).data ?? INBOX_VIEW.FEED;
  const listed = useQuery({ ...appStateQuery, select: selectShownInboxViews }).data;
  const shown = listed?.filter(drawnOnIos) ?? FEED_ALONE;
  const chosen = drawnOnIos(stored) ? stored : INBOX_VIEW.FEED;
  const [picked, choose] = useState<IosInboxView | undefined>(undefined);
  const view = picked !== undefined && shown.includes(picked) ? picked : chosen;

  return { view, shown, choose };
}

export function inboxViewMenu({ view, shown, choose }: InboxViewChoice): BarMenu | undefined {
  if (shown.length < 2) return undefined;

  return {
    label: INBOX_VIEW_MENU_LABEL,
    symbol: INBOX_VIEW_FACE[view].symbol,
    choices: shown.map((each) => ({
      ...INBOX_VIEW_FACE[each],
      on: each === view,
      onPress: () => choose(each),
    })),
    actions: [],
  };
}
