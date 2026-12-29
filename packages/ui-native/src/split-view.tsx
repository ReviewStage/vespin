import {
  ControlGroup,
  Divider,
  Host,
  HStack,
  Image,
  Menu,
  NavigationSplitView,
  NavigationStack,
  Section,
  Button as SwiftUIButton,
  Toggle,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  background,
  buttonStyle,
  disabled,
  foregroundStyle,
  frame,
  ignoreSafeArea,
  lineLimit,
  type ModifierConfig,
  menuIndicator,
  menuStyle,
  navigationSplitViewColumnWidth,
  navigationSplitViewStyle,
  navigationTitle,
  overlay,
  searchable,
  tint,
  toolbarTitleDisplayMode,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TaskStatus } from "@repo/features/task-wire";
import type { ConnectAgent } from "@repo/features/write-via";
import {
  createContext,
  Fragment,
  memo,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
} from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScaledSize } from "./accessibility.js";
import { BarContent } from "./bar-content.js";
import { type ColumnWidth, listColumnWidth } from "./column-width-model.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent, menuActContent, menuLabel } from "./glyph-label.js";
import { choiceContent, type MenuChoice } from "./list-row.js";
import { TILE_MARK_SCALE } from "./mark-look.js";
import {
  AgentTile,
  ConnectAppMark,
  MANAGER_FACE_SEAT,
  ManagerFace,
  PrivateMark,
  TaskStatusMark,
} from "./marks.js";
import { ReplayPrivate } from "./replay-private.js";
import type { MenuLead } from "./row-menu-model.js";
import { Text } from "./text.js";
import { titleMenuWidth } from "./title-menu-model.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LAYOUT_SIZE, MARK_SIZE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { useSideRail } from "./use-side-rail.js";

const BAR_ITEM_MENU = [menuStyle("button"), buttonStyle("plain"), menuIndicator("hidden")];

const LIST_COLUMN_WIDTH = { min: 280, ideal: 320, max: 480 } as const;

function useListColumnWidth(base: ColumnWidth): ColumnWidth {
  const { width, fontScale } = useWindowDimensions();

  return listColumnWidth(base, fontScale, width);
}

export const PATH_PART = " › ";

export type BarAction = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
};

export type BarMenuAction = MenuLead & {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly destructive?: boolean | undefined;
  readonly onPress: () => void;
};

export type BarMenuEntry = BarMenuAction | BarMenu;

export function isMenuEntry(entry: BarMenuEntry): entry is BarMenu {
  return "actions" in entry;
}

export const BAR_MENU_GROUP_LAYOUT = {
  LIST: "list",
  ROW: "row",
} as const;

export type BarMenuGroupLayout = (typeof BAR_MENU_GROUP_LAYOUT)[keyof typeof BAR_MENU_GROUP_LAYOUT];

export type BarMenuGroup = {
  readonly title?: string | undefined;
  readonly layout?: BarMenuGroupLayout | undefined;
  readonly choices?: readonly MenuChoice[] | undefined;
  readonly items: readonly BarMenuEntry[];
};

export type BarMenu = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly choices: readonly MenuChoice[];
  readonly actions: readonly BarMenuAction[];
  readonly submenus?: readonly BarMenu[] | undefined;
  readonly disabled?: boolean | undefined;
  readonly groups?: readonly BarMenuGroup[] | undefined;
};

function holds(group: BarMenuGroup): boolean {
  return group.items.length > 0 || (group.choices ?? []).length > 0;
}

function headHolds(menu: BarMenu): boolean {
  return menu.choices.length > 0 || menu.actions.length > 0 || (menu.submenus ?? []).length > 0;
}

export function menuOfGroups(
  label: string,
  symbol: Glyph,
  groups: readonly BarMenuGroup[],
): BarMenu | undefined {
  const held = groups.filter(holds);

  return held.length === 0 ? undefined : { label, symbol, choices: [], actions: [], groups: held };
}

export type BarSearch = {
  readonly placeholder: string;
  readonly text: string;
  readonly onChange: (text: string) => void;
  readonly refilled?: number | undefined;
};

export type BarPath = {
  readonly path: readonly string[];
  readonly status?: TaskStatus | undefined;
};

export type ColumnBar = {
  readonly title?: string | undefined;
  readonly leading?: ReactNode | undefined;
  readonly lead?: readonly BarAction[] | undefined;
  readonly path?: BarPath | undefined;
  readonly acts?: readonly BarFootItem[] | undefined;
  readonly menu?: BarMenu | undefined;
  readonly action?: BarAction | undefined;
  readonly search?: BarSearch | undefined;
  readonly foot?: readonly BarFootItem[] | undefined;
};

export type BarFootItem = BarAction | BarMenu;

export function isBarMenu(item: BarFootItem): item is BarMenu {
  return "actions" in item;
}

type SplitViewProps = {
  readonly sidebar: ReactNode;
  readonly sidebarBar?: ColumnBar | undefined;
  readonly detail: ReactNode;
  readonly detailBar?: ColumnBar | undefined;
  readonly sidebarShown: boolean;
  readonly onSidebarShownChange: (shown: boolean) => void;
};

export function groupKey(group: BarMenuGroup): string {
  return group.title ?? group.items[0]?.label ?? group.choices?.[0]?.label ?? "";
}

function MenuActs({ group }: { readonly group: BarMenuGroup }) {
  const colors = useColors();

  return (
    <>
      {(group.choices ?? []).map((choice) => (
        <Toggle
          key={choice.id ?? choice.label}
          {...choiceContent(choice, colors)}
          isOn={choice.on}
          onIsOnChange={() => choice.onPress()}
        />
      ))}
      {group.items.map((entry) =>
        isMenuEntry(entry) ? (
          <BarMenuButton key={entry.label} menu={entry} />
        ) : (
          <SwiftUIButton
            key={entry.label}
            {...(entry.mark === undefined
              ? menuActContent(entry.label, entry.symbol, entry.detail)
              : choiceContent(entry, colors))}
            onPress={entry.onPress}
            modifiers={[disabled(entry.disabled === true)]}
            {...(entry.destructive === true ? { role: "destructive" } : {})}
          />
        ),
      )}
    </>
  );
}

export function BarMenuContent({ menu }: { readonly menu: BarMenu }) {
  const colors = useColors();

  return (
    <>
      {menu.choices.map((choice) => (
        <Toggle
          key={choice.id ?? choice.label}
          {...choiceContent(choice, colors)}
          isOn={choice.on}
          onIsOnChange={() => choice.onPress()}
        />
      ))}
      {menu.actions.length === 0 ? null : <Divider />}
      <MenuActs group={{ items: [...menu.actions, ...(menu.submenus ?? [])] }} />
      {(menu.groups ?? []).map((group, at) =>
        group.layout === BAR_MENU_GROUP_LAYOUT.ROW ? (
          <Fragment key={groupKey(group)}>
            {at === 0 && !headHolds(menu) ? null : <Divider />}
            <ControlGroup>
              <MenuActs group={group} />
            </ControlGroup>
          </Fragment>
        ) : group.title === undefined ? (
          <Fragment key={groupKey(group)}>
            {at === 0 && !headHolds(menu) ? null : <Divider />}
            <MenuActs group={group} />
          </Fragment>
        ) : (
          <Section key={groupKey(group)} title={group.title}>
            <MenuActs group={group} />
          </Section>
        ),
      )}
    </>
  );
}

export const BarMenuButton = memo(function BarMenuButton({
  menu,
  modifiers = [],
  worded = false,
}: {
  readonly menu: BarMenu;
  readonly modifiers?: readonly ModifierConfig[] | undefined;
  readonly worded?: boolean | undefined;
}) {
  return (
    <Menu
      label={worded ? menu.label : menuLabel(menu.label, menu.symbol)}
      modifiers={[...modifiers, disabled(menu.disabled === true)]}
    >
      <BarMenuContent menu={menu} />
    </Menu>
  );
});

function BarMenuItem({ menu }: { readonly menu: BarMenu }) {
  return <BarMenuButton menu={menu} modifiers={BAR_ITEM_MENU} />;
}

export type StackTitleFace = {
  readonly face: ManagerFaceValue | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly app?: ConnectAgent | undefined;
  readonly working: boolean;
  readonly lock?: string | undefined;
};

function useTitleMenuHostStyle() {
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const rail = useSideRail();

  return {
    width: titleMenuWidth(width, { left, right }, rail),
    minHeight: LAYOUT_SIZE.TITLE_MENU.HEIGHT,
  } as const;
}

export function StackTitleMenu({
  title,
  menu,
  face,
  testId,
}: {
  readonly title: string;
  readonly menu: BarMenu | undefined;
  readonly face?: StackTitleFace | undefined;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const tile = useScaledSize(MARK_SIZE.LEAD);
  const hostStyle = useTitleMenuHostStyle();

  const lead =
    face?.app !== undefined ? (
      <ConnectAppMark agent={face.app} size={tile * TILE_MARK_SCALE} />
    ) : face !== undefined && (face.face !== undefined || face.harness !== undefined) ? (
      <AgentTile face={face.face} harness={face.harness} working={face.working} size={tile} />
    ) : null;

  const lock = face?.lock === undefined ? null : <PrivateMark />;
  const heard = face?.lock === undefined ? [] : [accessibilityValue(face.lock)];

  const words = (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.SCREEN_TITLE }), lineLimit(1), ...heard]}>
      {title}
    </Text>
  );

  if (menu === undefined) {
    return (
      <Host matchContents={{ vertical: true }} alignment="center" style={hostStyle}>
        <HStack spacing={GLYPH_GAP.REGULAR} modifiers={[foregroundStyle(colors.TEXT)]}>
          {lead}
          {words}
          {lock}
        </HStack>
      </Host>
    );
  }

  return (
    <Host matchContents={{ vertical: true }} alignment="center" style={hostStyle}>
      <Menu
        label={
          <HStack spacing={GLYPH_GAP.REGULAR}>
            {lead}
            {words}
            {lock}
          </HStack>
        }
        modifiers={[
          buttonStyle("glass"),
          SwiftModifiers.buttonBorderShape("capsule"),
          tint(colors.TEXT),
          menuIndicator("hidden"),
          accessibilityLabel(title),
          ...heard,
          ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
          disabled(menu.disabled === true),
        ]}
      >
        <BarMenuContent menu={menu} />
      </Menu>
    </Host>
  );
}

function BarActionButton({
  action,
  worded = false,
}: {
  readonly action: BarAction;
  readonly worded?: boolean | undefined;
}) {
  return (
    <SwiftUIButton
      {...actContent(action.label, worded ? undefined : action.symbol)}
      onPress={action.onPress}
      modifiers={[disabled(action.disabled === true)]}
    />
  );
}

function barActItems(acts: readonly BarFootItem[]): ReactElement[] {
  return acts.map((act) => (
    <ToolbarItem key={act.label} placement="topBarTrailing">
      {isBarMenu(act) ? <BarMenuItem menu={act} /> : <BarActionButton action={act} />}
    </ToolbarItem>
  ));
}

export function menuWithout(menu: BarMenu, acts: readonly BarFootItem[]): BarMenu {
  const barred = new Set(acts.map((act) => act.label));

  const groups = menu.groups
    ?.map((group) => ({ ...group, items: group.items.filter((entry) => !barred.has(entry.label)) }))
    .filter(holds);

  return {
    ...menu,
    actions: menu.actions.filter((action) => !barred.has(action.label)),
    submenus: menu.submenus?.filter((submenu) => !barred.has(submenu.label)),
    groups,
  };
}

function useSearchWords(search: BarSearch | undefined) {
  const text = useNativeState(search?.text ?? "");
  const query = search?.text ?? "";
  const searching = search !== undefined;

  useEffect(() => {
    text.set(query);
  }, [searching]);

  const refill = useEffectEvent(() => text.set(query));
  const refilled = search?.refilled;

  useEffect(() => {
    if (refilled !== undefined) refill();
  }, [refilled]);

  return text;
}

function barHolds(bar: ColumnBar): boolean {
  return (
    bar.leading !== undefined ||
    (bar.lead ?? []).length > 0 ||
    (bar.acts ?? []).length > 0 ||
    bar.path !== undefined ||
    bar.menu !== undefined ||
    bar.action !== undefined ||
    (bar.foot ?? []).length > 0
  );
}

function PathTitle({
  path,
  status,
  manager,
  actions = [],
  wrap = false,
}: {
  readonly path: readonly string[];
  readonly status?: TaskStatus | undefined;
  readonly manager?: ManagerFaceValue | undefined;
  readonly actions?: BarMenu["actions"] | undefined;
  readonly wrap?: boolean | undefined;
}) {
  const colors = useColors();
  const words = path.join(PATH_PART);
  const faceSize = useScaledSize(MARK_SIZE.GLYPH);

  const title = (
    <HStack spacing={GLYPH_GAP.REGULAR}>
      {manager !== undefined ? (
        <ManagerFace face={manager} size={faceSize} seat={MANAGER_FACE_SEAT.WORDS} />
      ) : status === undefined ? null : (
        <TaskStatusMark status={status} />
      )}
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
          foregroundStyle(colors.TEXT_MUTED),
          ...(wrap ? [] : [lineLimit(1)]),
        ]}
      >
        {words}
      </Text>
      {actions.length === 0 ? null : (
        <Image
          {...glyphImage(GLYPH.UNFOLDED)}
          size={MARK_SIZE.SMALL_GLYPH}
          color={colors.TEXT_MUTED}
          modifiers={[accessibilityHidden(true)]}
        />
      )}
    </HStack>
  );

  if (actions.length === 0) return title;

  return (
    <Menu label={title} modifiers={[...BAR_ITEM_MENU, accessibilityLabel(words)]}>
      {actions.map((action) => (
        <SwiftUIButton
          key={action.label}
          {...(action.mark === undefined
            ? actContent(action.label, action.symbol)
            : choiceContent(action, colors))}
          onPress={action.onPress}
          modifiers={[disabled(action.disabled === true)]}
        />
      ))}
    </Menu>
  );
}

export function StackPathTitle({
  path,
  status,
}: {
  readonly path: readonly string[];
  readonly status: TaskStatus;
}) {
  const hostStyle = useTitleMenuHostStyle();

  return (
    <ReplayPrivate>
      <Host matchContents={{ vertical: true }} alignment="center" style={hostStyle}>
        <PathTitle path={path} status={status} />
      </Host>
    </ReplayPrivate>
  );
}

function Column({
  view,
  bar = {},
  sidebar = false,
  system = false,
}: {
  readonly view: ReactNode;
  readonly bar?: ColumnBar | undefined;
  readonly sidebar?: boolean | undefined;
  readonly system?: boolean | undefined;
}) {
  const colors = useColors();
  const text = useSearchWords(bar.search);
  const listWidth = useListColumnWidth(LIST_COLUMN_WIDTH);
  const ruled = sidebar && !system;

  const stacked = (
    <ZStack
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }),
        background(colors.GROUND),
        ...(ruled ? [navigationSplitViewColumnWidth(listWidth)] : []),
        ...(bar.title !== undefined
          ? [
              navigationTitle(bar.title),
              toolbarTitleDisplayMode(system ? "inline" : sidebar ? "large" : "inlineLarge"),
            ]
          : [toolbarTitleDisplayMode("inline")]),
      ]}
    >
      {ruled ? (
        <HStack spacing={0}>
          <ZStack>{view}</ZStack>
          <Divider
            modifiers={[
              overlay({ color: colors.CHIP_EDGE }),
              ignoreSafeArea({ edges: "vertical" }),
            ]}
          />
        </HStack>
      ) : (
        view
      )}
    </ZStack>
  );

  const barred = !barHolds(bar) ? (
    stacked
  ) : (
    <Toolbar>
      {stacked}
      <BarContent>
        {bar.leading === undefined ? null : (
          <ToolbarItem placement="topBarLeading">{bar.leading}</ToolbarItem>
        )}
        {(bar.lead ?? []).map((act) => (
          <ToolbarItem key={act.label} placement="topBarLeading">
            <BarActionButton action={act} />
          </ToolbarItem>
        ))}
        {bar.path === undefined ? null : (
          <ToolbarItem placement="principal">
            <PathTitle path={bar.path.path} status={bar.path.status} />
          </ToolbarItem>
        )}
        {barActItems(bar.acts ?? [])}
        {bar.action === undefined ? null : (
          <ToolbarItem placement="topBarTrailing">
            <BarActionButton action={bar.action} />
          </ToolbarItem>
        )}
        {bar.menu === undefined ? null : (
          <ToolbarItem placement="topBarTrailing">
            <BarMenuItem menu={bar.menu} />
          </ToolbarItem>
        )}
        {(bar.foot ?? []).map((item) => (
          <ToolbarItem key={item.label} placement="bottomBar">
            {isBarMenu(item) ? (
              <BarMenuButton menu={item} modifiers={BAR_ITEM_MENU} worded />
            ) : (
              <BarActionButton action={item} worded />
            )}
          </ToolbarItem>
        ))}
      </BarContent>
    </Toolbar>
  );

  if (bar.search === undefined) return barred;

  return (
    <Toolbar
      modifiers={[
        searchable(text, {
          placement: sidebar ? "sidebar" : "navigationBarDrawer",
          prompt: bar.search.placeholder,
          onChange: bar.search.onChange,
        }),
      ]}
    >
      {barred}
    </Toolbar>
  );
}

export function SplitView({
  sidebar,
  sidebarBar,
  detail,
  detailBar,
  sidebarShown,
  onSidebarShownChange,
}: SplitViewProps) {
  return (
    <NavigationSplitView
      columnVisibility={sidebarShown ? "all" : "detailOnly"}
      onColumnVisibilityChange={(visibility) => {
        if (visibility === "automatic") return;

        onSidebarShownChange(visibility === "all" || visibility === "doubleColumn");
      }}
      modifiers={[navigationSplitViewStyle("balanced")]}
    >
      <NavigationSplitView.Sidebar>
        <Column view={sidebar} bar={sidebarBar} sidebar />
      </NavigationSplitView.Sidebar>
      <NavigationSplitView.Detail>
        <Column view={detail} bar={detailBar} />
      </NavigationSplitView.Detail>
    </NavigationSplitView>
  );
}

export const ShowSidebarContext = createContext<BarAction | undefined>(undefined);

export function ListColumn({
  view,
  bar = {},
}: {
  readonly view: ReactNode;
  readonly bar?: ColumnBar | undefined;
}) {
  const colors = useColors();
  const showSidebar = useContext(ShowSidebarContext);
  const lead = [...(showSidebar === undefined ? [] : [showSidebar]), ...(bar.lead ?? [])];

  return (
    <Host style={{ flex: 1 }} modifiers={[tint(colors.TEXT)]}>
      <NavigationStack>
        <Column view={view} bar={{ ...bar, lead }} sidebar system />
      </NavigationStack>
    </Host>
  );
}

export function SidebarColumn({
  view,
  foot,
}: {
  readonly view: ReactNode;
  readonly foot: ReactNode;
}) {
  const colors = useColors();

  return (
    <Host style={{ flex: 1 }} ignoreSafeArea="keyboard" modifiers={[tint(colors.TEXT)]}>
      <VStack spacing={0}>
        {view}
        {foot}
      </VStack>
    </Host>
  );
}
