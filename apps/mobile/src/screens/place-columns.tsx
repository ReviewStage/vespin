import { IOS_TAB } from "@repo/features/ios-app-links";
import type { ReactNode } from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { usePlaceStanding } from "../place-standing.js";
import { AutomationsListColumn, AutomationsSearchProvider } from "./automation-screens.js";
import { DmsListColumn } from "./dms-screens.js";
import { InboxHeldProvider, InboxListColumn } from "./inbox-screens.js";
import { SearchListColumn, SearchWordsProvider } from "./search-screens.js";
import { TasksListColumn } from "./task-screens.js";

export function PlaceListColumn() {
  return (
    <FaceAsking>
      <PlaceList />
    </FaceAsking>
  );
}

function PlaceList() {
  const place = usePlaceStanding();

  switch (place) {
    case IOS_TAB.INBOX:
      return <InboxListColumn />;
    case IOS_TAB.TASKS:
      return <TasksListColumn />;
    case IOS_TAB.DMS:
      return <DmsListColumn />;
    case IOS_TAB.SEARCH:
      return <SearchListColumn />;
    case IOS_TAB.AUTOMATIONS:
      return <AutomationsListColumn />;
  }
}

export function PlacesHeldProvider({ children }: { readonly children: ReactNode }) {
  return (
    <InboxHeldProvider>
      <SearchWordsProvider>
        <AutomationsSearchProvider>{children}</AutomationsSearchProvider>
      </SearchWordsProvider>
    </InboxHeldProvider>
  );
}
