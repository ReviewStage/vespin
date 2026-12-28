import {
  AccountBarItem,
  type ColumnBar,
  MARK_SIZE,
  SWITCHER_LOOK,
  WorkspaceSwitcherItem,
} from "@repo/ui-native";
import { useNavigation } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useSettingsAccount } from "../settings-button.js";
import { useAppSidebar, useSidebarShown } from "../sidebar-shown.js";
import { useListStands, useShowSidebarAct } from "../split-columns.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";

type ListColumn = {
  readonly view: ReactNode;
  readonly bar: ColumnBar;
  readonly chosen: boolean;
};

type SidebarVisibility = {
  readonly sidebarShown: boolean;
  readonly onSidebarShownChange: (shown: boolean) => void;
};

type FirstColumn = SidebarVisibility & {
  readonly sidebar: ReactNode;
  readonly sidebarBar: ColumnBar;
};

export function useDetailColumnBar(bar: ColumnBar | undefined): ColumnBar {
  const listStands = useListStands();
  const showSidebar = useShowSidebarAct();
  const appSidebar = useAppSidebar();

  if (appSidebar && listStands) return { ...bar, lead: [] };

  return { ...bar, lead: showSidebar === undefined ? [] : [showSidebar] };
}

export function useSplitBuild(): number {
  const navigation = useNavigation();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [build, setBuild] = useState(0);
  const stale = useRef(!navigation.isFocused());
  const builtLandscape = useRef(landscape);
  const landscapeRef = useRef(landscape);

  useEffect(() => {
    landscapeRef.current = landscape;

    if (navigation.isFocused()) builtLandscape.current = landscape;
  }, [landscape, navigation]);

  useFocusEffect(
    useCallback(() => {
      if (builtLandscape.current !== landscapeRef.current) {
        builtLandscape.current = landscapeRef.current;

        if (stale.current) {
          stale.current = false;
          setBuild((last) => last + 1);
        }
      } else {
        stale.current = false;
      }

      return () => {
        stale.current = true;
      };
    }, []),
  );

  return build;
}

export function useListColumn(list: ListColumn): FirstColumn {
  const account = useSettingsAccount();
  const switcher = useWorkspaceSwitcher();
  const { shown, setShown } = useSidebarShown();
  const navigation = useNavigation();
  const [kept, keep] = useState(shown);
  const appSidebar = useAppSidebar();

  useFocusEffect(
    useCallback(() => {
      keep(shown);
    }, [shown]),
  );

  const leading =
    switcher !== undefined ? (
      <WorkspaceSwitcherItem
        {...switcher}
        look={SWITCHER_LOOK.TILE}
        tileSize={MARK_SIZE.COLUMN_BAR_FACE}
      />
    ) : account === undefined ? undefined : (
      <AccountBarItem {...account} />
    );

  return {
    sidebar: list.view,
    sidebarBar: {
      ...list.bar,
      leading: appSidebar || (list.bar.lead ?? []).length > 0 ? undefined : leading,
    },
    sidebarShown: !list.chosen || (navigation.isFocused() ? shown : kept),
    onSidebarShownChange: (next) => {
      if (navigation.isFocused() && list.chosen) setShown(next);
    },
  };
}
