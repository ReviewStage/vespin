import {
  AccountBarItem,
  type ColumnBar,
  MARK_SIZE,
  SWITCHER_LOOK,
  WorkspaceSwitcherItem,
} from "@repo/ui-native";
import { useFocusEffect, useNavigation } from "expo-router";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useSettingsAccount } from "../settings-button.js";
import { APP_SIDEBAR, useSidebarShown } from "../sidebar-shown.js";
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

  if (APP_SIDEBAR && listStands) return { ...bar, lead: [] };

  return { ...bar, lead: showSidebar === undefined ? [] : [showSidebar] };
}

export function useSplitBuild(): number {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [build, setBuild] = useState(0);
  const stale = useRef(false);
  const builtLandscape = useRef(landscape);

  useFocusEffect(
    useCallback(() => {
      if (builtLandscape.current !== landscape) {
        builtLandscape.current = landscape;

        if (stale.current) {
          stale.current = false;
          setBuild((last) => last + 1);
        }
      }

      return () => {
        stale.current = true;
      };
    }, [landscape]),
  );

  return build;
}

export function useListColumn(list: ListColumn): FirstColumn {
  const account = useSettingsAccount();
  const switcher = useWorkspaceSwitcher();
  const { shown, setShown } = useSidebarShown();
  const navigation = useNavigation();
  const [kept, keep] = useState(shown);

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
      leading: APP_SIDEBAR || (list.bar.lead ?? []).length > 0 ? undefined : leading,
    },
    sidebarShown: !list.chosen || (navigation.isFocused() ? shown : kept),
    onSidebarShownChange: (next) => {
      if (navigation.isFocused() && list.chosen) setShown(next);
    },
  };
}
