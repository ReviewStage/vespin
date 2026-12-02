// place-columns.tsx -- an iPad's middle column, the list of the place standing (the Inbox, DMs, Search, or Automations; none for Tasks, whose tree the sidebar holds), and what each place holds above the system's split view for its list and its page alike.

import { IOS_TAB } from "@repo/features/ios-app-links";
import type { ReactNode } from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { usePlaceStanding } from "../place-standing.js";
import { AutomationsListColumn, AutomationsSearchProvider } from "./automation-screens.js";
import { DmsListColumn } from "./dms-screens.js";
import { InboxHeldProvider, InboxListColumn } from "./inbox-screens.js";
import { SearchListColumn, SearchWordsProvider } from "./search-screens.js";

/**
 * The middle column of an iPad's split view: the list of the place its
 * sidebar picked, beside the picked row's page, as Mail stands a mailbox's
 * messages between its mailboxes and the message. Each list reads what its
 * place holds above the split view (`PlacesHeldProvider`), which its page in
 * the last column reads too, and hands a pick to that page's route.
 */
export function PlaceListColumn() {
  // Note that the column stands the face picker its Managers' rows open (`FaceAsking`), as each iPhone list screen stands its own.
  return (
    <FaceAsking>
      <PlaceList />
    </FaceAsking>
  );
}

/** The list of the place standing, in the middle column. */
function PlaceList() {
  const place = usePlaceStanding();

  switch (place) {
    case IOS_TAB.INBOX:
      return <InboxListColumn />;
    // Note that Tasks draws no list here, since the sidebar holds its tree and its column stands aside (`useListStandsAside`).
    case IOS_TAB.TASKS:
      return null;
    case IOS_TAB.DMS:
      return <DmsListColumn />;
    case IOS_TAB.SEARCH:
      return <SearchListColumn />;
    case IOS_TAB.AUTOMATIONS:
      return <AutomationsListColumn />;
    case undefined:
      return null;
  }
}

/** What an iPad's places hold above the system's split view, so a place's list and its page share it, as columns under one root share their context. */
export function PlacesHeldProvider({ children }: { readonly children: ReactNode }) {
  return (
    <InboxHeldProvider>
      <SearchWordsProvider>
        <AutomationsSearchProvider>{children}</AutomationsSearchProvider>
      </SearchWordsProvider>
    </InboxHeldProvider>
  );
}
