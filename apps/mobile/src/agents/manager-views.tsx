import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
  managerViewsShown,
} from "@repo/features/manager-overview-model";
import { BarScopes } from "@repo/ui-native";
import type { NativeStackHeaderItem } from "expo-router";

export type ManagerViews = {
  readonly view: ManagerView;
  readonly waiting: number;
  readonly inbox: boolean;
  readonly pinned: number;
  readonly developer: boolean;
  readonly choose: (view: ManagerView) => void;
};

function viewCount(view: ManagerView, { waiting, pinned }: ManagerViews): number | undefined {
  switch (view) {
    case MANAGER_VIEW.INBOX:
      return waiting;
    case MANAGER_VIEW.CHAT_PINS:
      return pinned;
    case MANAGER_VIEW.MESSAGES:
    case MANAGER_VIEW.OVERVIEW:
    case MANAGER_VIEW.TRANSCRIPT:
      return undefined;
  }
}

export function ManagerViewsSwitch({ views }: { readonly views: ManagerViews }) {
  return (
    <BarScopes
      label={MANAGER_VIEW_WORDS.LABEL}
      scopes={managerViewsShown({
        view: views.view,
        inbox: views.inbox,
        pinned: views.pinned > 0,
        overview: true,
        developer: views.developer,
      }).map((each) => ({
        label: MANAGER_VIEW_WORDS[each],
        count: viewCount(each, views),
        selected: views.view === each,
        onPress: () => views.choose(each),
      }))}
    />
  );
}

export function managerViewsItem(views: ManagerViews): NativeStackHeaderItem {
  return {
    type: "custom",
    element: <ManagerViewsSwitch views={views} />,
    hidesSharedBackground: true,
  };
}
