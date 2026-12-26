import { IOS_TAB } from "@repo/features/ios-app-links";
import { usePlaceStanding } from "../place-standing.js";
import { SearchListColumn } from "./search-screens.js";

export function PlaceListColumn() {
  return usePlaceStanding() === IOS_TAB.SEARCH ? <SearchListColumn /> : null;
}
