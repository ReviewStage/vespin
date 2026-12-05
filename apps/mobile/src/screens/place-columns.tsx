import { IOS_TAB } from "@repo/features/ios-app-links";
import type { ReactNode } from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { usePlaceStanding } from "../place-standing.js";
import { InboxHeldProvider } from "./inbox-screens.js";
import { SearchListColumn, SearchWordsProvider } from "./search-screens.js";

export function PlaceListColumn() {
  return (
    <FaceAsking>
      <PlaceList />
    </FaceAsking>
  );
}

function PlaceList() {
  return usePlaceStanding() === IOS_TAB.SEARCH ? <SearchListColumn /> : null;
}

export function PlacesHeldProvider({ children }: { readonly children: ReactNode }) {
  return (
    <InboxHeldProvider>
      <SearchWordsProvider>{children}</SearchWordsProvider>
    </InboxHeldProvider>
  );
}
