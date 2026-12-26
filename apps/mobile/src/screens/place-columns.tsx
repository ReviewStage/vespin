import { IOS_TAB } from "@repo/features/ios-app-links";
import { FaceAsking } from "../agents/face-ask.js";
import { usePlaceStanding } from "../place-standing.js";
import { SearchListColumn } from "./search-screens.js";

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
