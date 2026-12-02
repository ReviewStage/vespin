// dms-screens.tsx -- the DMs tab: the reader's Managers and agents in the chosen workspace, one conversation each, unread first, each opening its page; its ⋯ holding New Manager and Sort by.

import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { IOS_TAB, iosAgentRoute, iosRouteAgent } from "@repo/features/ios-app-links";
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
import { SettingsBarButton } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { TabColumns } from "../split-columns.js";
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

/** The DMs tab's words: its title, its ⋯, and what it says while it lists nothing or nothing is picked beside it. */
const DMS_WORDS = {
  TITLE: "DMs",
  MORE: "More",
  NEW_MANAGER: "New Manager",
  SORT_BY: "Sort by",
  NONE: "No conversations yet",
  NONE_HINT: "Managers and the agents you start stand here.",
  NO_SELECTION: "No conversation selected",
} as const;

/** Where New Manager opens, as a sheet over the tabs. */
const NEW_MANAGER_ROUTE = "/new-manager";

/**
 * The DMs list's ⋯: New Manager, and Sort by, the account's sort of the rows neither unread nor pinned, as the
 * desktop's Managers head offers it.
 */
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

/**
 * The DMs as rows: each a Manager or an agent on one line, unread first,
 * then the reader's pins, then the rest (`useDms`), its press opening its
 * page on the stack it stands on, its swipes, long press and pin an agent
 * row's own. An empty workspace says so in the list's place.
 */
function DmsRows({
  dms,
  open,
}: {
  readonly dms: DmsShown;
  /** The agent whose page stands open beside the list, which its row stands selected for; none where the list stands alone. */
  readonly open?: string | undefined;
}) {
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
      onSelect={(id) => router.push(onOwnTab(iosAgentRoute(id)))}
      onRefresh={refreshTasks}
      // Note that No DMs is said only once the DMs are read, from the device or the service, so a list still reading stands empty rather than claiming the workspace holds none.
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

/** The DMs tab's root under the Stack's bar, in an iPhone's window either size: its title large, the switcher leading the bar, its ⋯, and New task floating over the tab bar (`NewTaskFloats`). */
function DmsStackScreen() {
  const dms = useDms();
  const menu = useDmsMenu(dms);
  const switcher = useWorkspaceSwitcher();
  const compose = useComposeAction();
  const rail = useSideRail();

  return (
    <FaceAsking>
      <Stack.Screen options={{ title: DMS_WORDS.TITLE }} />
      <SettingsBarButton switcher={switcher} />
      <Stack.Toolbar placement="right">
        {stackBarMenu(menu, rail)}
        {/* Note that New task ends the bar as its compose only where it does not float over the tab bar (`COMPOSE_FLOATS`). */}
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

/**
 * The DMs root on an iPad: the conversation opened beside the list, pushed
 * on DMs' own stack, as Messages stands a conversation beside its list, and
 * none before one is, New task leading its bar; the list stands in the
 * middle column (`DmsListColumn`).
 */
function DmsPageScreen() {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();

  return (
    <TabColumns
      build={build}
      sidebar={null}
      detail={<NoSelection title={DMS_WORDS.NO_SELECTION} />}
      detailBar={detailBar}
    />
  );
}

/**
 * The DMs in an iPad's middle column, beside the sidebar, under the
 * column's title and ⋯. Note that the column names DMs its own tab, as a
 * tab's stack names its screens, because it stands outside every stack: a
 * conversation then opens on DMs' stack beside the column, rather than on
 * the agent's own Tasks.
 */
export function DmsListColumn() {
  const dms = useDms();
  const menu = useDmsMenu(dms);
  // Note that the row of the agent whose page stands beside the list stands selected, and none once it is gone back from, because the native list keeps its own selection and lets it go only as the selection it is handed changes, so a second tap on the same row after Back opened nothing.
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

/** The DMs tab's root: the list under the Stack's bar, or on an iPad the conversation picked beside its list column. */
export function DmsListScreen() {
  return APP_SIDEBAR ? <DmsPageScreen /> : <DmsStackScreen />;
}
