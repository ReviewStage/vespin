import {
  MANAGER_VIEW,
  MANAGER_VIEW_ORDER,
  MANAGER_VIEW_WORDS,
  type ManagerView,
} from "@repo/features/manager-overview-model";
import { BarScopes } from "@repo/ui-native";
import type { NativeStackHeaderItem } from "expo-router";

export type ManagerViews = {
  readonly view: ManagerView;
  readonly waiting: number;
  readonly inbox: boolean;
  readonly choose: (view: ManagerView) => void;
};

export function ManagerViewsSwitch({ views }: { readonly views: ManagerViews }) {
  return (
    <BarScopes
      label={MANAGER_VIEW_WORDS.LABEL}
      scopes={MANAGER_VIEW_ORDER.filter(
        (each) => each !== MANAGER_VIEW.INBOX || views.inbox || views.view === each,
      ).map((each) => ({
        label: MANAGER_VIEW_WORDS[each],
        count: each === MANAGER_VIEW.INBOX ? views.waiting : undefined,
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
