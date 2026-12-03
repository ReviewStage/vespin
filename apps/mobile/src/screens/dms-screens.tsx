import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { IOS_TAB, iosAgentRoute, iosRouteAgent } from "@repo/features/ios-app-links";
import { isPendingManager } from "@repo/features/pending-managers-model";
import { MANAGER_SORT, MANAGER_SORT_WORDS } from "@repo/features/workspace-managers-model";
import {
  type BarMenu,
  EmptyState,
  GLYPH,
  glyphSymbol,
  LIST_LOOK,
  ListColumn,
  ListSection,
  NoSelection,
  RowList,
  Screen,
  useSideRail,
} from "@repo/ui-native";
import { Stack, usePathname, useRouter } from "expo-router";
import { FaceAsking } from "../agents/face-ask.js";
import { type DmsShown, useDms } from "../agents/use-dms.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { SettingsBarButton, useRailSwitcher } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { TabColumns, useListOverEmptyPage } from "../split-columns.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useTabDrawnCount } from "../tab-drawn.js";
import { OwnTabContext, useOnOwnTab } from "../tab-route.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import {
  COMPOSE_FLOATS,
  NewTaskFloats,
  useComposeAction,
  useDetailColumnBar,
  useSplitBuild,
} from "./app-sidebar.js";
import { DmTaskRow, useAgentRowAsk } from "./task-screens.js";

const DMS_WORDS = {
  TITLE: "DMs",
  MORE: "More",
  NEW_MANAGER: "New Manager",
  SORT_BY: "Sort by",
  NONE: "No conversations yet",
  NONE_HINT: "Managers and the agents you start stand here.",
  NO_SELECTION: "No conversation selected",
} as const;

const NEW_MANAGER_ROUTE = "/new-manager";

function useDmsMenu(dms: DmsShown): BarMenu {
  const router = useRouter();
  const { sort, onSort } = dms.sorting;

  return {
    label: DMS_WORDS.MORE,
    symbol: GLYPH.MORE,
    choices: [],
    actions: [
      {
        label: DMS_WORDS.NEW_MANAGER,
        symbol: GLYPH.ADD,
        onPress: () => router.push(NEW_MANAGER_ROUTE),
      },
    ],
    submenus: [
      {
        label: DMS_WORDS.SORT_BY,
        symbol: GLYPH.OPTIONS,
        actions: [],
        choices: Object.values(MANAGER_SORT).map((each) => ({
          label: MANAGER_SORT_WORDS[each],
          on: sort === each,
          onPress: () => onSort(each),
        })),
      },
    ],
  };
}

function DmsRows({ dms, open }: { readonly dms: DmsShown; readonly open?: string | undefined }) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const asking = useAgentRowAsk();
  const { refreshTasks } = useInboxActs();
  const { rows } = dms.list;
  useTabDrawnCount(PRODUCT_SURFACE.DMS, rows.length > 0);

  return (
    <RowList
      look={LIST_LOOK.PLAIN}
      selected={open}
      onSelect={(id) => {
        // Note that a Manager still on its way names no Manager yet, so it opens nothing.
        if (rows.some((row) => row.agent.id === id && isPendingManager(row.agent))) return;
        router.push(onOwnTab(iosAgentRoute(id)));
      }}
      onRefresh={refreshTasks}
      empty={
        rows.length === 0 && dms.read ? (
          <EmptyState title={DMS_WORDS.NONE} symbol={GLYPH.DMS} description={DMS_WORDS.NONE_HINT} />
        ) : undefined
      }
    >
      <ListSection>
        {rows.map((row) => (
          <DmTaskRow key={row.agent.id} row={row} asking={asking} />
        ))}
      </ListSection>
    </RowList>
  );
}

function DmsStackScreen() {
  const dms = useDms();
  const menu = useDmsMenu(dms);
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const compose = useComposeAction();
  const rail = useSideRail();

  return (
    <FaceAsking>
      <Stack.Screen options={{ title: DMS_WORDS.TITLE }} />
      <SettingsBarButton switcher={switcher} />
      <Stack.Toolbar placement="right">
        {railSwitcher}
        {stackBarMenu(menu, rail)}
        {COMPOSE_FLOATS ? null : (
          <Stack.Toolbar.Button
            icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
            accessibilityLabel={compose.label}
            onPress={compose.onPress}
          >
            {compose.label}
          </Stack.Toolbar.Button>
        )}
      </Stack.Toolbar>
      <NewTaskFloats>
        <Screen>
          <DmsRows dms={dms} />
        </Screen>
      </NewTaskFloats>
    </FaceAsking>
  );
}

function DmsPageScreen() {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();

  useListOverEmptyPage(true);

  return (
    <TabColumns
      build={build}
      sidebar={null}
      detail={<NoSelection title={DMS_WORDS.NO_SELECTION} />}
      detailBar={detailBar}
    />
  );
}

export function DmsListColumn() {
  const dms = useDms();
  const menu = useDmsMenu(dms);
  const open = iosRouteAgent(usePathname());

  return (
    <ListColumn
      view={
        <OwnTabContext value={IOS_TAB.DMS}>
          <DmsRows dms={dms} open={open} />
        </OwnTabContext>
      }
      bar={{ title: DMS_WORDS.TITLE, menu }}
    />
  );
}

export function DmsListScreen() {
  return APP_SIDEBAR ? <DmsPageScreen /> : <DmsStackScreen />;
}
