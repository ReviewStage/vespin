import {
  Button,
  Divider,
  Group,
  HStack,
  Image,
  List,
  Menu,
  Overlay,
  Section,
  Spacer,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import type { ModifierConfig } from "@expo/ui/swift-ui/modifiers";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  accessibilityValue,
  animation,
  background,
  buttonStyle,
  containerRelativeFrame,
  environment,
  fixedSize,
  foregroundStyle,
  frame,
  imageScale,
  labelStyle,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listSectionMargins,
  listSectionSpacing,
  listStyle,
  menuIndicator,
  menuStyle,
  monospacedDigit,
  onAppear,
  onDisappear,
  overlay,
  padding,
  refreshable,
  rotationEffect,
  scrollContentBackground,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { searchTokens } from "@repo/features/search-tokens";
import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import { Predicate } from "effect";
import {
  Children,
  createContext,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import {
  useAccessibilitySize,
  useAnnounced,
  useReduceMotion,
  useScaledSize,
} from "./accessibility.js";
import { type FieldMenu, FilterChip, type ListScopes, ScopeControl, TextMenu } from "./button.js";
import { FadingScroll } from "./fading-scroll.js";
import { FoldCaret } from "./fold-caret.js";
import { font } from "./font.js";
import { useDockRoom } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage, type MarkLook } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import {
  dropLink,
  floatingFieldRoom,
  headerMenu,
  holdsPlace,
  rowHeard,
  rowMinHeight,
  softTopEdge,
  stackScrollEdge,
} from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import { type LongPressGroup, ROW_HEAD_LOOK, TaskRowLookContext } from "./list-row.js";
import { Avatar, RepositoryPicture, ToneGlyph } from "./marks.js";
import { type ListNarrowing, NewAbovePill, useListNewAbove } from "./new-above.js";
import { OFFLINE_READ, useServiceReached } from "./offline-read-model.js";
import { ProblemLine } from "./problem-line.js";
import { ReadingSidesContext, useReadingColumn, useReadingSides } from "./reading-width.js";
import { useRollingCount } from "./rolling-count.js";
import { menuPressAt, menuTree } from "./row-menu-model.js";
import {
  RowChoosingContext,
  RowGroupedContext,
  RowOpenContext,
  RowPickContext,
  RowPickedContext,
  RowSearchedContext,
  RowSelectedContext,
  RowSidebarPickedContext,
  RowSystemLookContext,
} from "./row-open.js";
import { InsidePageScroll } from "./scroll.js";
import { sectionInk } from "./section-ink.js";
import { type BarMenu, BarMenuButton, BarMenuContent } from "./split-view.js";
import { Text } from "./text.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_SIZE,
  LEAD_COLUMN,
  type LeadColumn,
  MARK_SIZE,
  PRESS_SIZE,
  ROW_INSET,
  ROW_MIN_HEIGHT,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE, type TypeRole } from "./tokens/type.js";
import { type SwitcherWorkspace, WorkspaceTile } from "./workspace-tile.js";

const NO_NARROWING: ListNarrowing = [];

const FOLD_HEARD = { OPEN: "Expanded", SHUT: "Collapsed" } as const;

const FNV = { OFFSET: 0x811c9dc5, PRIME: 0x01000193, SEPARATOR: 0x1f } as const;

const FOLD_HINT = "Shows or hides the rows it holds";

const FOLD_TURN = { OPEN: 0, FOLDED: -90 } as const;

const ADD_TARGET = { WIDTH: PRESS_SIZE, HEIGHT: PRESS_SIZE } as const;

const SIDEBAR_HEAD_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

export const SECTION_LOOK = {
  CAPTION: "caption",
  GROUP: "group",
  HOME: "home",
} as const;

export type SectionLook = (typeof SECTION_LOOK)[keyof typeof SECTION_LOOK];

const HEADER_VERTICAL = {
  [SECTION_LOOK.CAPTION]: SPACE_OFF_GRID.S2_5,
  [SECTION_LOOK.GROUP]: ROW_INSET.VERTICAL,
  [SECTION_LOOK.HOME]: 0,
} as const satisfies Record<SectionLook, number>;

const HEADER_GAP = {
  [SECTION_LOOK.CAPTION]: { lead: SPACE_OFF_GRID.S2_5, parts: GLYPH_GAP.REGULAR },
  [SECTION_LOOK.GROUP]: { lead: SPACE_OFF_GRID.S2_5, parts: GLYPH_GAP.REGULAR },
  [SECTION_LOOK.HOME]: { lead: ROW_HEAD_LOOK.AGENTS.gap, parts: GLYPH_GAP.REGULAR },
} as const satisfies Record<SectionLook, { readonly lead: number; readonly parts: number }>;

const HEADER_TYPE = {
  [SECTION_LOOK.CAPTION]: { style: TYPE_ROLE.GROUP_HEADER, weight: "medium" },
  [SECTION_LOOK.GROUP]: { style: TYPE_ROLE.SECTION_HEAD, weight: "bold" },
  [SECTION_LOOK.HOME]: { style: TYPE_ROLE.ROW_LINE, weight: "medium" },
} as const satisfies Record<
  SectionLook,
  { readonly style: TypeRole; readonly weight: "medium" | "semibold" | "bold" }
>;

export const LIST_LOOK = {
  PLAIN: "plain",
  DETAIL: "insetGrouped",
  SIDEBAR: "sidebar",
} as const;

export type ListLook = (typeof LIST_LOOK)[keyof typeof LIST_LOOK];

const ListLookContext = createContext<ListLook | undefined>(undefined);

const SectionPartedContext = createContext(false);

export type RowChoosing = {
  readonly chosen: readonly string[];
  readonly onChoose: (ids: readonly string[]) => void;
};

const NO_PICK_ECHO: readonly string[] = [];

export type RowPicking = {
  readonly picked: readonly string[];
  readonly onPick: (id: string) => void;
};

type RowListProps = {
  readonly look: ListLook;
  readonly selected?: string | undefined;
  readonly onSelect?: ((id: string) => void) | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
  readonly choosing?: RowChoosing | undefined;
  readonly picking?: RowPicking | undefined;
  readonly searched?: string | undefined;
  readonly lead?: ReactNode | undefined;
  readonly scopes?: ListScopes | undefined;
  readonly scopesMenu?: BarMenu | undefined;
  readonly narrowing?: ListScopes | undefined;
  readonly filters?: ListFilters | undefined;
  readonly empty?: ReactNode | undefined;
  readonly onChooseStart?: ((ids: readonly string[]) => void) | undefined;
  readonly holdsRows?: boolean | undefined;
  readonly barStands?: boolean | undefined;
  readonly headersPin?: boolean | undefined;
  readonly newAbove?:
    | {
        readonly keys: readonly string[];
        readonly narrowing: ListNarrowing;
        readonly shown?: readonly string[] | undefined;
        readonly rising?: readonly string[] | undefined;
      }
    | undefined;
  readonly children: ReactNode;
};

function orderOf<Item>(data: readonly Item[], keyOf: (item: Item) => string): number {
  let hash: number = FNV.OFFSET;

  for (const item of data) {
    const key = keyOf(item);

    for (let index = 0; index < key.length; index++) {
      hash = Math.imul(hash ^ key.charCodeAt(index), FNV.PRIME);
    }

    hash = Math.imul(hash ^ FNV.SEPARATOR, FNV.PRIME);
  }

  return hash;
}

function dragChosen(
  selection: readonly (string | number)[],
  open: string | undefined,
): readonly string[] {
  return selection.filter(Predicate.isString).filter((id) => id !== open);
}

function selectedId(selection: readonly (string | number)[]): string | undefined {
  const first = selection[0];

  return Predicate.isString(first) ? first : undefined;
}

function listGround(colors: BrandColors, look: ListLook): readonly ModifierConfig[] {
  return [background(look === LIST_LOOK.DETAIL ? colors.GROUPED : colors.GROUND)];
}

function EmptyRow({ children }: { readonly children: ReactNode }) {
  return (
    <ZStack
      modifiers={[
        listRowBackground("clear"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowSeparator("hidden"),
      ]}
    >
      <Spacer modifiers={[containerRelativeFrame({ axes: "vertical", count: 4, span: 3 })]} />
      <HStack>
        <InsidePageScroll>{children}</InsidePageScroll>
      </HStack>
    </ZStack>
  );
}

function DockEndRoom() {
  const room = useDockRoom();

  if (room === 0) return null;

  return (
    <Spacer
      modifiers={[
        frame({ height: room }),
        listRowBackground("clear"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowSeparator("hidden"),
      ]}
    />
  );
}

export function ScopeRow({
  scopes,
  menu,
}: {
  readonly scopes: ListScopes;
  readonly menu?: BarMenu | undefined;
}) {
  const colors = useColors();

  if (menu === undefined) {
    return (
      <HStack
        modifiers={[
          listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
          listRowBackground("clear"),
          listRowSeparator("hidden"),
        ]}
      >
        <ScopeControl {...scopes} />
      </HStack>
    );
  }

  return (
    <HStack
      spacing={SPACE.S2}
      alignment="center"
      modifiers={[
        padding({ horizontal: SPACE.S4, top: SPACE.S1, bottom: SPACE.S2 }),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowBackground("clear"),
        listRowSeparator("hidden"),
      ]}
    >
      <ScopeControl {...scopes} inset={false} />
      <BarMenuButton
        menu={menu}
        modifiers={[
          menuStyle("button"),
          buttonStyle("bordered"),
          SwiftModifiers.buttonBorderShape("circle"),
          tint(colors.TEXT),
          menuIndicator("hidden"),
          labelStyle("iconOnly"),
          fixedSize(),
          accessibilityLabel(menu.label),
        ]}
      />
    </HStack>
  );
}

export type ListFilter = {
  readonly label: string;
  readonly set: boolean;
  readonly menu: FieldMenu;
};

export type ListFilters = {
  readonly label: string;
  readonly filters: readonly ListFilter[];
  readonly tally?: string | undefined;
  readonly order?: Omit<ListFilter, "set"> | undefined;
};

function TallyRow({
  tally,
  order,
}: {
  readonly tally: string | undefined;
  readonly order: ListFilters["order"];
}) {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <HStack
      alignment="center"
      modifiers={[
        padding({ horizontal: inset.margin, bottom: SPACE.S1 }),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowBackground("clear"),
        listRowSeparator("hidden"),
      ]}
    >
      {tally === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            monospacedDigit(),
            lineLimit(1),
          ]}
        >
          {tally}
        </Text>
      )}
      <Spacer />
      {order === undefined ? null : <TextMenu label={order.label} menu={order.menu} />}
    </HStack>
  );
}

function FilterRow({ filters }: { readonly filters: ListFilters }) {
  const stacked = useAccessibilitySize();
  const inset = useRowInset();

  const each = filters.filters.map((filter) => (
    <FilterChip key={filter.menu.label} label={filter.label} set={filter.set} menu={filter.menu} />
  ));

  const edge = padding({ horizontal: inset.margin, top: SPACE.S1, bottom: SPACE.S2 });

  const chips = (
    <HStack
      modifiers={[
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowBackground("clear"),
        listRowSeparator("hidden"),
      ]}
    >
      {stacked ? (
        <VStack
          alignment="leading"
          spacing={SPACE.S2}
          modifiers={[edge, accessibilityLabel(filters.label)]}
        >
          {each}
        </VStack>
      ) : (
        <FadingScroll modifiers={[accessibilityLabel(filters.label)]}>
          <HStack spacing={SPACE.S2} modifiers={[edge]}>
            {each}
          </HStack>
        </FadingScroll>
      )}
    </HStack>
  );

  return (
    <Section modifiers={[listSectionMargins({ edges: "top", length: 0 })]}>
      {chips}
      {filters.tally === undefined && filters.order === undefined ? null : (
        <TallyRow tally={filters.tally} order={filters.order} />
      )}
    </Section>
  );
}

export function RowList({
  look,
  selected,
  onSelect,
  onRefresh,
  choosing,
  picking,
  searched,
  lead,
  scopes,
  scopesMenu,
  narrowing,
  filters,
  empty,
  onChooseStart,
  holdsRows = false,
  barStands = false,
  headersPin = false,
  newAbove,
  children,
}: RowListProps) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const searchedWords = useMemo(() => searchTokens(searched ?? ""), [searched]);
  const reading = useReadingColumn();
  const dragged = useRef(false);
  const chooses = choosing !== undefined;
  const sidebar = look === LIST_LOOK.SIDEBAR;
  const grouped = look === LIST_LOOK.DETAIL;
  const picked = useContext(RowPickContext);

  const landed = useListNewAbove(
    newAbove?.keys,
    newAbove?.narrowing ?? NO_NARROWING,
    newAbove?.shown,
    newAbove?.rising,
  );

  const holds = holdsRows || newAbove !== undefined;

  const [pickEcho, setPickEcho] = useState<readonly string[]>(NO_PICK_ECHO);

  useEffect(() => {
    if (pickEcho !== NO_PICK_ECHO) setPickEcho(NO_PICK_ECHO);
  }, [pickEcho]);

  const pickedIds = useMemo(
    () => (picking === undefined ? undefined : new Set(picking.picked)),
    [picking],
  );

  useEffect(() => {
    if (!chooses) dragged.current = false;
  }, [chooses]);

  const chosen = choosing?.chosen;
  const picks = picking !== undefined;

  const selection = useMemo((): string[] => {
    if (chosen !== undefined) return [...chosen];

    if (picks) return [...pickEcho];

    return selected === undefined ? [] : [selected];
  }, [chosen, picks, pickEcho, selected]);

  const { scroll } = landed;
  const countsAbove = newAbove !== undefined;
  const startsChoosing = onChooseStart !== undefined;

  const list = (
    <List
      key={landed.drawn}
      selection={selection}
      {...(onChooseStart === undefined
        ? {}
        : {
            editing: chooses,
            onEditingChange: (editing: boolean, ticked: readonly (string | number)[]) => {
              if (!editing || chooses) return;

              dragged.current = true;
              onChooseStart(dragChosen(ticked, selected));
            },
          })}
      onSelectionChange={(next, editing) => {
        if (choosing !== undefined) {
          choosing.onChoose(next.filter(Predicate.isString));

          return;
        }

        if (picking !== undefined) {
          const id = selectedId(next);

          if (id === undefined) return;
          setPickEcho([id]);
          picking.onPick(id);

          return;
        }

        const ids = next.filter(Predicate.isString);

        if (onChooseStart !== undefined && (editing || dragged.current)) {
          onChooseStart(dragChosen(next, selected));

          return;
        }

        if (onChooseStart !== undefined && ids.length > 1) {
          onChooseStart(ids);

          return;
        }

        const id = selectedId(next);

        if (id === undefined || onSelect === undefined) return;
        picked?.();
        onSelect(id);
      }}
      modifiers={useMemo(
        () => [
          listStyle(look),
          scrollContentBackground("hidden"),
          ...(sidebar ? [] : listGround(colors, look)),
          ...reading.modifiers,
          ...(sidebar ? [] : [rowMinHeight(ROW_MIN_HEIGHT)]),
          ...(look === LIST_LOOK.DETAIL ? [listSectionSpacing("compact")] : []),
          scrollDismissesKeyboard("interactively"),
          floatingFieldRoom(),
          stackScrollEdge({ inline: barStands }),
          ...(headersPin ? [] : [softTopEdge()]),
          ...(holds ? [holdsPlace()] : []),
          ...(!countsAbove ? [] : [scroll]),
          ...(onRefresh === undefined || chooses ? [] : [refreshable(onRefresh)]),
          ...(!chooses ? [] : [tint(colors.ACCENT)]),
          ...(!chooses || startsChoosing ? [] : [environment("editMode", "active")]),
          ...(reduceMotion ? [] : [animation(Animation.default, chooses)]),
        ],
        [
          look,
          sidebar,
          colors,
          reading.modifiers,
          barStands,
          headersPin,
          holds,
          countsAbove,
          scroll,
          onRefresh,
          chooses,
          startsChoosing,
          reduceMotion,
        ],
      )}
    >
      <ReadingSidesContext value={reading.sides}>
        <ListLookContext value={look}>
          <RowGroupedContext value={grouped}>
            <RowSystemLookContext value={sidebar}>
              <RowOpenContext value={onSelect}>
                <RowSelectedContext
                  value={choosing === undefined && !sidebar ? selected : undefined}
                >
                  <RowSidebarPickedContext value={sidebar ? selected : undefined}>
                    {lead === undefined || choosing !== undefined ? null : lead}
                    {scopes === undefined || choosing !== undefined ? null : (
                      <ScopeRow scopes={scopes} menu={scopesMenu} />
                    )}
                    {narrowing === undefined || choosing !== undefined ? null : (
                      <ScopeRow scopes={narrowing} />
                    )}
                    {filters === undefined || choosing !== undefined ? null : (
                      <FilterRow filters={filters} />
                    )}
                    <RowSearchedContext value={searchedWords}>
                      <RowChoosingContext value={choosing !== undefined}>
                        <RowPickedContext value={pickedIds}>{children}</RowPickedContext>
                      </RowChoosingContext>
                    </RowSearchedContext>
                    {empty === undefined ? null : <EmptyRow>{empty}</EmptyRow>}
                    {choosing === undefined ? <DockEndRoom /> : null}
                  </RowSidebarPickedContext>
                </RowSelectedContext>
              </RowOpenContext>
            </RowSystemLookContext>
          </RowGroupedContext>
        </ListLookContext>
      </ReadingSidesContext>
    </List>
  );

  if (newAbove === undefined) return list;

  return (
    <Overlay alignment="top">
      {list}
      <Overlay.Content>
        <NewAbovePill count={landed.count} onShow={landed.onShow} />
      </Overlay.Content>
    </Overlay>
  );
}

export function PartedSections({ children }: { readonly children: ReactNode }) {
  return Children.toArray(children).map((section, index) => (
    <SectionPartedContext
      key={isValidElement(section) && section.key !== null ? section.key : index}
      value={index > 0}
    >
      {section}
    </SectionPartedContext>
  ));
}

export function HomeSections({ children }: { readonly children: ReactNode }) {
  return (
    <TaskRowLookContext value={ROW_HEAD_LOOK.AGENTS}>
      <PartedSections>{children}</PartedSections>
    </TaskRowLookContext>
  );
}

export function SidebarRule() {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <VStack
      spacing={0}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
        listRowInsets({ leading: inset.margin, trailing: inset.margin, top: 0, bottom: 0 }),
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        accessibilityHidden(true),
      ]}
    >
      <Divider modifiers={[overlay({ color: colors.CHIP_EDGE_STRONG })]} />
    </VStack>
  );
}

type RowForEachProps<Item> = {
  readonly data: readonly Item[];
  readonly keyOf: (item: Item) => string;
  readonly children: (item: Item) => ReactElement;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
};

export function RowForEach<Item>({ data, keyOf, children, onAtEnd }: RowForEachProps<Item>) {
  const reduceMotion = useReduceMotion();
  const last = data.at(-1);
  const lastKey = last === undefined ? undefined : keyOf(last);

  return (
    <List.ForEach
      data={data}
      keyExtractor={keyOf}
      modifiers={reduceMotion ? [] : [animation(Animation.default, orderOf(data, keyOf))]}
    >
      {({ item }) =>
        onAtEnd !== undefined && keyOf(item) === lastKey ? (
          <RunEnd key={lastKey} onAtEnd={onAtEnd}>
            {children(item)}
          </RunEnd>
        ) : (
          children(item)
        )
      }
    </List.ForEach>
  );
}

export function RunEnd({
  onAtEnd,
  children,
}: {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly children: ReactElement;
}) {
  const [shown, show] = useState(false);

  useEffect(() => {
    if (!shown) return undefined;

    return () => onAtEnd(false);
  }, [shown, onAtEnd]);

  useEffect(() => {
    if (shown) onAtEnd(true);
  });

  const modifiers = useMemo(() => [onAppear(() => show(true)), onDisappear(() => show(false))], []);

  return <Group modifiers={modifiers}>{children}</Group>;
}

type SectionOwner =
  | { readonly workspace: SwitcherWorkspace }
  | {
      readonly person: {
        readonly name: string;
        readonly picture?: string | undefined;
      };
    };

type ListSectionProps = {
  readonly title?: string | undefined;
  readonly count?: number | undefined;
  readonly mark?: MarkLook | undefined;
  readonly glyph?: Glyph | undefined;
  readonly glyphColor?: TaskSectionIconColor | undefined;
  readonly emoji?: string | undefined;
  readonly repository?: string | undefined;
  readonly owner?: SectionOwner | undefined;
  readonly leadColumn?: LeadColumn | undefined;
  readonly look?: SectionLook | undefined;
  readonly foldable?: boolean | undefined;
  readonly folded?: boolean | undefined;
  readonly onFold?: ((folded: boolean) => void) | undefined;
  readonly footer?: string | undefined;
  readonly footerTone?: FooterTone | undefined;
  readonly footerLink?: FooterLink | undefined;
  readonly footerAct?: SectionWordsAct | undefined;
  readonly footerComesAndGoes?: boolean | undefined;
  readonly onDropLink?: ((url: string) => void) | undefined;
  readonly progress?: SectionProgress | undefined;
  readonly add?: SectionAdd | undefined;
  readonly options?: BarMenu | undefined;
  readonly more?: SectionWordsAct | undefined;
  readonly act?: SectionWordsAct | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly children: ReactNode;
};

type SectionWordsAct = {
  readonly label: string;
  readonly heard: string;
  readonly onPress: () => void;
};

type SectionProgress = {
  readonly done: number;
  readonly total: number;
  readonly heard: string;
};

type SectionAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
};

type SectionAdd = {
  readonly label: string;
  readonly acts: readonly SectionAct[];
};

function progressKey({ done, total }: SectionProgress): number {
  return ((done + total) * (done + total + 1)) / 2 + total;
}

function GroupHeader({
  title,
  count,
  progress,
  mark,
  glyph,
  glyphColor,
  emoji,
  repository,
  owner,
  leadColumn: ownColumn,
  look,
  sidebar,
  folded,
  endRoom,
}: {
  readonly title: string;
  readonly count: number | undefined;
  readonly progress: SectionProgress | undefined;
  readonly mark: MarkLook | undefined;
  readonly glyph: Glyph | undefined;
  readonly glyphColor: TaskSectionIconColor | undefined;
  readonly emoji: string | undefined;
  readonly repository: string | undefined;
  readonly owner: SectionOwner | undefined;
  readonly leadColumn: LeadColumn | undefined;
  readonly look: SectionLook;
  readonly sidebar: boolean;
  readonly folded: boolean | undefined;
  readonly endRoom: boolean;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const grouped = useContext(RowGroupedContext);
  const reduceMotion = useReduceMotion();
  const stacked = useAccessibilitySize();
  const group = look !== SECTION_LOOK.CAPTION;
  const leadColumn = sidebar && ownColumn !== undefined ? LEAD_COLUMN.SIDEBAR : ownColumn;
  const chevron = useScaledSize(MARK_SIZE.FOLD);
  const leadSize = group ? MARK_SIZE.SECTION_GLYPH : (leadColumn?.mark ?? MARK_SIZE.INLINE_GLYPH);
  const glyphSize = useScaledSize(leadSize);
  const leadWidth = useScaledSize(leadColumn?.width ?? MARK_SIZE.LEAD);
  const rolling = useRollingCount(progress === undefined ? (count ?? 0) : progressKey(progress));
  const textStyle = HEADER_TYPE[look].style;
  const home = look === SECTION_LOOK.HOME;
  const systemHead = sidebar && !home;

  const lead =
    owner !== undefined ? (
      <HStack modifiers={[accessibilityHidden()]}>
        {"workspace" in owner ? (
          <WorkspaceTile workspace={owner.workspace} size={glyphSize} />
        ) : (
          <Avatar name={owner.person.name} picture={owner.person.picture} size={glyphSize} />
        )}
      </HStack>
    ) : repository !== undefined ? (
      <RepositoryPicture repository={repository} size={glyphSize} />
    ) : emoji !== undefined ? (
      <Text modifiers={[font({ textStyle }), accessibilityHidden()]}>{emoji}</Text>
    ) : glyph === undefined ? null : (
      <Image
        {...glyphImage(glyph)}
        {...(systemHead ? {} : { size: glyphSize })}
        {...(glyphColor !== undefined
          ? { color: sectionInk(glyphColor, dark) }
          : systemHead
            ? {}
            : { color: colors.TEXT_MUTED })}
        modifiers={[
          ...(systemHead ? [font({ textStyle: TYPE_ROLE.ROW_TITLE }), imageScale("medium")] : []),
          accessibilityHidden(),
        ]}
      />
    );

  const figureLook = sidebar
    ? [font({ textStyle: TYPE_ROLE.SIDEBAR_HEAD }), monospacedDigit()]
    : [font({ textStyle }), monospacedDigit(), foregroundStyle(colors.TEXT_MUTED)];

  const figures = home ? null : progress !== undefined ? (
    <Text modifiers={[...figureLook, accessibilityLabel(progress.heard), ...rolling]}>
      {`${progress.done}/${progress.total}`}
    </Text>
  ) : count === undefined ? null : (
    <Text modifiers={[...figureLook, ...rolling]}>{String(count)}</Text>
  );

  const words = (
    <Text
      modifiers={
        systemHead
          ? [
              font({ textStyle: TYPE_ROLE.SIDEBAR_HEAD }),
              lineLimit(stacked ? SIDEBAR_HEAD_LINES.ACCESSIBILITY : SIDEBAR_HEAD_LINES.STANDARD),
            ]
          : [
              font({
                textStyle,
                weight:
                  grouped && look === SECTION_LOOK.CAPTION ? "semibold" : HEADER_TYPE[look].weight,
              }),
              foregroundStyle(group && !home ? colors.TEXT : colors.TEXT_MUTED),
              ...(sidebar
                ? [
                    lineLimit(
                      stacked ? SIDEBAR_HEAD_LINES.ACCESSIBILITY : SIDEBAR_HEAD_LINES.STANDARD,
                    ),
                  ]
                : []),
            ]
      }
    >
      {title}
    </Text>
  );

  const countUnder = sidebar && stacked;

  const titled =
    home && folded !== undefined ? (
      <HStack spacing={GLYPH_GAP.REGULAR}>
        {words}
        <FoldCaret folded={folded} />
      </HStack>
    ) : (
      words
    );

  const chevronMark =
    folded === undefined || home ? null : (
      <Image
        {...glyphImage(GLYPH.UNFOLDED)}
        size={chevron}
        color={colors.TEXT_MUTED}
        modifiers={[
          rotationEffect(folded ? FOLD_TURN.FOLDED : FOLD_TURN.OPEN),
          ...(reduceMotion ? [] : [animation(Animation.default, folded)]),
        ]}
      />
    );

  const toned =
    mark === undefined ? null : (
      <ToneGlyph glyph={mark.symbol} tone={mark.tone} textStyle={textStyle} hidden />
    );

  const whole = [
    SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
    accessibilityElement("combine"),
    accessibilityAddTraits(["isHeader"]),
    ...(home && folded === undefined && count !== undefined
      ? [accessibilityValue(String(count))]
      : []),
  ];

  const gaps = HEADER_GAP[systemHead ? SECTION_LOOK.GROUP : look];
  const leadGap = leadColumn === undefined ? gaps.parts : gaps.lead;

  if (stacked && !sidebar) {
    const under =
      leadColumn !== undefined ? leadWidth + leadGap : lead === null ? 0 : glyphSize + leadGap;

    const endLine = toned !== null || figures !== null || chevronMark !== null || endRoom;

    return (
      <VStack
        alignment="leading"
        spacing={SPACE.S1}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }), ...whole]}
      >
        <HStack spacing={leadGap}>
          {leadColumn === undefined ? (
            lead
          ) : (
            <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>
          )}
          {titled}
        </HStack>
        {endLine ? (
          <HStack
            spacing={gaps.parts}
            modifiers={[
              padding({ leading: under, trailing: endRoom ? ADD_TARGET.WIDTH : 0 }),
              frame({ minHeight: endRoom ? ADD_TARGET.HEIGHT : 0 }),
            ]}
          >
            {toned}
            {figures}
            <Spacer />
            {chevronMark}
          </HStack>
        ) : null}
      </VStack>
    );
  }

  return (
    <HStack spacing={gaps.parts} modifiers={whole}>
      <HStack spacing={leadGap}>
        {leadColumn === undefined ? (
          lead
        ) : (
          <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>
        )}
        {countUnder ? (
          <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
            {titled}
            {figures}
          </VStack>
        ) : (
          titled
        )}
      </HStack>
      {toned}
      {sidebar ? <Spacer /> : null}
      {countUnder ? null : figures}
      {sidebar ? null : <Spacer />}
      {chevronMark}
    </HStack>
  );
}

function SectionAddButton({
  add,
  sidebar = false,
}: {
  readonly add: SectionAdd;
  readonly sidebar?: boolean | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const [only, ...rest] = add.acts;

  if (only === undefined) return null;

  const glyph = (
    <Image
      {...glyphImage(GLYPH.ADD)}
      size={size}
      color={colors.TEXT_MUTED}
      modifiers={[
        frame({
          minWidth: ADD_TARGET.WIDTH,
          minHeight: ADD_TARGET.HEIGHT,
          alignment: sidebar ? "center" : "trailing",
        }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    />
  );

  const target = [buttonStyle("borderless")];

  if (rest.length === 0) {
    return (
      <Button onPress={only.onPress} modifiers={[...target, accessibilityLabel(only.label)]}>
        {glyph}
      </Button>
    );
  }

  return (
    <Menu label={glyph} modifiers={[...target, accessibilityLabel(add.label)]}>
      {add.acts.map((act) => (
        <Button key={act.label} {...actContent(act.label, act.symbol)} onPress={act.onPress} />
      ))}
    </Menu>
  );
}

function SectionOptionsButton({
  options,
  sidebar = false,
}: {
  readonly options: BarMenu;
  readonly sidebar?: boolean | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);

  const glyph = (
    <Image
      {...glyphImage(options.symbol)}
      size={size}
      color={colors.TEXT_MUTED}
      modifiers={[
        frame({
          minWidth: ADD_TARGET.WIDTH,
          minHeight: ADD_TARGET.HEIGHT,
          alignment: sidebar ? "center" : "trailing",
        }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    />
  );

  return (
    <Menu label={glyph} modifiers={[buttonStyle("borderless"), accessibilityLabel(options.label)]}>
      <BarMenuContent menu={options} />
    </Menu>
  );
}

function SectionAddRoom() {
  return (
    <Spacer modifiers={[frame({ width: ADD_TARGET.WIDTH, height: 0 }), accessibilityHidden()]} />
  );
}

export const FOOTER_TONE = {
  NOTE: "note",
  FAILURE: "failure",
  DANGER: "danger",
  READ_FAILED: "read-failed",
} as const;

export type FooterTone = (typeof FOOTER_TONE)[keyof typeof FOOTER_TONE];

type FooterLink = {
  readonly label: string;
  readonly address: string;
};

export function footerToneOf(refusal: string | undefined): FooterTone {
  return refusal === undefined ? FOOTER_TONE.NOTE : FOOTER_TONE.FAILURE;
}

export function SectionFooter({
  words,
  tone,
  link,
  act,
}: {
  readonly words: string;
  readonly tone: FooterTone;
  readonly link?: FooterLink | undefined;
  readonly act?: SectionWordsAct | undefined;
}) {
  const colors = useColors();
  const reached = useServiceReached();
  const offline = tone === FOOTER_TONE.READ_FAILED && !reached;
  const failure = tone === FOOTER_TONE.FAILURE || (tone === FOOTER_TONE.READ_FAILED && reached);
  const danger = tone === FOOTER_TONE.DANGER;
  useAnnounced(failure || danger ? words : undefined, true);

  const type = font({ textStyle: TYPE_ROLE.GROUP_FOOTER });

  if (offline) return <Text modifiers={[type]}>{OFFLINE_READ.title}</Text>;

  if (failure) return <ProblemLine text={words} />;

  if (danger) {
    const said = <Text modifiers={[type, foregroundStyle(colors.DANGER)]}>{words}</Text>;

    if (act === undefined) return said;

    return (
      <HStack spacing={SPACE.S2} alignment="firstTextBaseline">
        {said}
        <Button
          onPress={act.onPress}
          modifiers={[buttonStyle("borderless"), accessibilityLabel(act.heard)]}
        >
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.GROUP_FOOTER, weight: "semibold" }),
              foregroundStyle(colors.ACCENT_TEXT),
            ]}
          >
            {act.label}
          </Text>
        </Button>
      </HStack>
    );
  }

  if (link === undefined) return <Text modifiers={[type]}>{words}</Text>;

  return (
    <Text modifiers={[type, tint(colors.ACCENT)]}>
      {`${words} `}
      <Text markdownEnabled>{`[${link.label}](${link.address})`}</Text>
    </Text>
  );
}

function SectionWordsButton({ more }: { readonly more: SectionWordsAct }) {
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);

  return (
    <Button
      onPress={more.onPress}
      modifiers={[buttonStyle("borderless"), accessibilityLabel(more.heard)]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: grouped ? "semibold" : "medium" }),
          foregroundStyle(grouped ? colors.ACCENT_TEXT : colors.TEXT),
          frame({ minHeight: ADD_TARGET.HEIGHT, alignment: "trailing" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        {more.label}
      </Text>
    </Button>
  );
}

export interface SectionFold {
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
}

export function SectionHeadRow({
  title,
  count,
  fold,
  children,
}: {
  readonly title: string;
  readonly count?: number | undefined;
  readonly fold?: SectionFold | undefined;
  readonly children?: ReactNode;
}) {
  const inset = useRowInset();
  const shown = count === 0 ? undefined : count;

  const head = (
    <GroupHeader
      title={title}
      count={shown}
      progress={undefined}
      mark={undefined}
      glyph={undefined}
      glyphColor={undefined}
      emoji={undefined}
      repository={undefined}
      owner={undefined}
      leadColumn={undefined}
      look={SECTION_LOOK.CAPTION}
      sidebar={false}
      folded={fold?.folded}
      endRoom={false}
    />
  );

  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowSeparator("hidden"),
        listRowBackground("clear"),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      <HStack
        modifiers={[
          padding({
            leading: inset.lead,
            trailing: inset.margin,
            vertical: HEADER_VERTICAL[SECTION_LOOK.CAPTION],
          }),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {fold === undefined ? (
          head
        ) : (
          <Button
            onPress={() => fold.onFold(!fold.folded)}
            modifiers={[
              buttonStyle("plain"),
              accessibilityAddTraits(["isHeader"]),
              accessibilityLabel(`${title}${shown === undefined ? "" : `, ${shown}`}`),
              accessibilityValue(fold.folded ? FOLD_HEARD.SHUT : FOLD_HEARD.OPEN),
              accessibilityHint(FOLD_HINT),
            ]}
          >
            {head}
          </Button>
        )}
      </HStack>
      {children}
    </VStack>
  );
}

export function ListSection({
  title,
  count,
  progress,
  mark,
  glyph,
  glyphColor,
  emoji,
  repository,
  owner,
  leadColumn,
  look: sectionLook = SECTION_LOOK.CAPTION,
  foldable = false,
  folded: held,
  onFold,
  footer,
  footerTone = FOOTER_TONE.NOTE,
  footerLink,
  footerAct,
  footerComesAndGoes = false,
  onDropLink,
  add,
  options,
  more,
  act,
  menu = [],
  children,
}: ListSectionProps) {
  const [own, setOwn] = useState(false);
  const look = useContext(ListLookContext);
  const sidebar = look === LIST_LOOK.SIDEBAR;
  const ownCaret = !sidebar || sectionLook === SECTION_LOOK.HOME;
  const folds = foldable || (sidebar && title !== undefined && footer === undefined);
  const folded = foldable ? (held ?? own) : own;
  const stacked = useAccessibilitySize();
  const parted = useContext(SectionPartedContext);
  const reduceMotion = useReduceMotion();
  const inset = useRowInset();
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const sides = useReadingSides();

  const headerLead =
    leadColumn !== undefined
      ? inset.margin + leadColumn.gutter
      : sectionLook === SECTION_LOOK.HOME
        ? inset.margin
        : inset.lead;

  const setFolded = (next: boolean) => {
    setOwn(next);
    onFold?.(next);
  };

  const shown = count === 0 ? undefined : count;
  const words = more ?? act;
  const loneAdd = add !== undefined && words === undefined && options === undefined;

  const label =
    title === undefined ? undefined : (
      <GroupHeader
        title={title}
        count={shown}
        progress={progress}
        mark={mark}
        glyph={glyph}
        glyphColor={glyphColor}
        emoji={emoji}
        repository={repository}
        owner={owner}
        leadColumn={leadColumn}
        look={sectionLook}
        sidebar={sidebar}
        folded={folds && ownCaret ? folded : undefined}
        endRoom={loneAdd && stacked && !sidebar}
      />
    );

  const heard = `${title}${shown === undefined ? "" : `, ${shown}`}`;
  const fold = folds ? () => setFolded(!folded) : undefined;

  const heading = [
    accessibilityAddTraits(["isHeader"]),
    accessibilityLabel(heard),
    ...(folds
      ? [
          accessibilityValue(folded ? FOLD_HEARD.SHUT : FOLD_HEARD.OPEN),
          accessibilityHint(FOLD_HINT),
        ]
      : []),
  ];

  const menuShown = menu.some((group) => group.length > 0);

  const tree = menuShown
    ? JSON.stringify({
        groups: menuTree(menu, {
          act: colors.TEXT_MUTED,
          tone: (tone) => toneColor(colors, tone),
          section: (color) => sectionInk(color, dark),
        }),
      })
    : undefined;

  const pressMenu = (path: readonly number[]) => menuPressAt(menu, path)?.();

  const pressed =
    label === undefined ? undefined : tree !== undefined ? (
      <HStack
        modifiers={[
          headerMenu(tree, pressMenu, fold),
          buttonStyle("plain"),
          ...heading,
          rowHeard(tree, pressMenu),
        ]}
      >
        {label}
      </HStack>
    ) : fold === undefined ? (
      label
    ) : (
      <Button onPress={fold} modifiers={[buttonStyle("plain"), ...heading]}>
        {label}
      </Button>
    );

  const dropped =
    pressed === undefined || onDropLink === undefined ? (
      pressed
    ) : (
      <HStack modifiers={[dropLink(onDropLink)]}>{pressed}</HStack>
    );

  const addSlot =
    add !== undefined ? (
      <Overlay alignment="center">
        <SectionAddRoom />
        <Overlay.Content>
          <SectionAddButton add={add} sidebar={sidebar} />
        </Overlay.Content>
      </Overlay>
    ) : stacked || (shown === undefined && progress === undefined) ? null : (
      <SectionAddRoom />
    );

  const header =
    dropped === undefined ? (
      dropped
    ) : sidebar ? (
      <HStack spacing={0}>
        {dropped}
        {words === undefined ? null : <SectionWordsButton more={words} />}
        {options === undefined ? null : <SectionOptionsButton options={options} sidebar />}
        {addSlot}
      </HStack>
    ) : add === undefined && words === undefined && options === undefined ? (
      dropped
    ) : loneAdd ? (
      <Overlay alignment={stacked ? "bottomTrailing" : "trailing"}>
        <HStack modifiers={[padding({ trailing: stacked ? 0 : ADD_TARGET.WIDTH })]}>
          {dropped}
        </HStack>
        <Overlay.Content>
          <SectionAddButton add={add} />
        </Overlay.Content>
      </Overlay>
    ) : (
      <HStack spacing={0}>
        {dropped}
        {words === undefined ? null : <SectionWordsButton more={words} />}
        {options === undefined ? null : <SectionOptionsButton options={options} />}
        {add === undefined ? null : <SectionAddButton add={add} />}
      </HStack>
    );

  const modifiers = [...(folds && !reduceMotion ? [animation(Animation.default, folded)] : [])];

  const edges = listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 });

  const paddedBeside = (beside: number) => [
    padding({
      leading: beside + headerLead,
      trailing: beside + inset.margin,
      vertical: HEADER_VERTICAL[sectionLook],
    }),
    frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" as const }),
  ];

  const padded = paddedBeside(0);
  const outsideRows = paddedBeside(sides);

  const plainList = look !== LIST_LOOK.DETAIL && !sidebar;

  const headRow =
    header === undefined || !plainList || sectionLook !== SECTION_LOOK.HOME ? undefined : (
      <VStack
        spacing={0}
        modifiers={[
          edges,
          padding({ top: parted ? SPACE.S4 : 0 }),
          listRowBackground("clear"),
          listRowSeparator("hidden"),
        ]}
      >
        <HStack modifiers={[frame({ minHeight: LAYOUT_SIZE.SECTION_PART.HEAD_HEIGHT }), ...padded]}>
          {header}
        </HStack>
      </VStack>
    );

  const partRow =
    header !== undefined ||
    !plainList ||
    !parted ||
    sectionLook !== SECTION_LOOK.GROUP ? undefined : (
      <VStack
        spacing={0}
        modifiers={[
          edges,
          padding({ top: LAYOUT_SIZE.SECTION_PART.UNHEADED_GAP }),
          listRowBackground("clear"),
          listRowSeparator("hidden"),
          accessibilityHidden(true),
        ]}
      >
        <Divider modifiers={[overlay({ color: colors.CHIP_EDGE })]} />
      </VStack>
    );

  const grounded =
    headRow !== undefined ? undefined : header === undefined || !plainList ? (
      header
    ) : sectionLook !== SECTION_LOOK.CAPTION && parted ? (
      <VStack spacing={0} modifiers={[edges, padding({ top: SPACE_OFF_GRID.S5_5 })]}>
        <Divider modifiers={[overlay({ color: colors.CHIP_EDGE })]} />
        <HStack modifiers={outsideRows}>{header}</HStack>
      </VStack>
    ) : (
      <HStack modifiers={[edges, ...outsideRows]}>{header}</HStack>
    );

  const footerWords =
    footer === undefined ? undefined : (
      <SectionFooter words={footer} tone={footerTone} link={footerLink} act={footerAct} />
    );

  const expansion =
    sidebar && folds && !ownCaret
      ? { isExpanded: !folded, onIsExpandedChange: (expanded: boolean) => setFolded(!expanded) }
      : {};

  return (
    <Section
      modifiers={modifiers}
      {...expansion}
      {...(grounded === undefined ? {} : { header: grounded })}
      {...(footer === undefined && !footerComesAndGoes
        ? {}
        : {
            footer: footerComesAndGoes ? (
              <VStack alignment="leading">{footerWords}</VStack>
            ) : plainList && sides > 0 ? (
              <VStack alignment="leading" modifiers={[padding({ horizontal: sides })]}>
                {footerWords}
              </VStack>
            ) : (
              footerWords
            ),
          })}
    >
      {headRow}
      {partRow}
      {folds && folded ? [] : children}
    </Section>
  );
}
