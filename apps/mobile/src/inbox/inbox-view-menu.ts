import { selectInboxView, selectShownInboxViews } from "@repo/host/app-state-reads";
import { INBOX_VIEW, type InboxView } from "@repo/settings/inbox-view";
import { type BarMenu, GLYPH, type Glyph } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

const FEED_ALONE: readonly InboxView[] = [INBOX_VIEW.FEED];

const INBOX_VIEW_MENU_LABEL = "Inbox view";

export const INBOX_VIEW_FACE = {
  [INBOX_VIEW.FEED]: { label: "Feed", symbol: GLYPH.ACTIVITY },
  [INBOX_VIEW.FOCUS]: { label: "Focus", symbol: GLYPH.STACK },
} as const satisfies Record<InboxView, { readonly label: string; readonly symbol: Glyph }>;

export interface InboxViewChoice {
  readonly view: InboxView;
  readonly shown: readonly InboxView[];
  readonly choose: (view: InboxView) => void;
}

export function useInboxViewChoice(): InboxViewChoice {
  const chosen = useQuery({ ...appStateQuery, select: selectInboxView }).data ?? INBOX_VIEW.FEED;
  const shown = useQuery({ ...appStateQuery, select: selectShownInboxViews }).data ?? FEED_ALONE;
  const [picked, choose] = useState<InboxView | undefined>(undefined);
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
