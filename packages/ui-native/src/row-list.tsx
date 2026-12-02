// row-list.tsx -- a list of rows and its sections, as SwiftUI's own List draws them, each section under a small muted header that folds.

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
  foregroundStyle,
  frame,
  imageScale,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listSectionSpacing,
  listStyle,
  monospacedDigit,
  onAppear,
  onDisappear,
  onGeometryChange,
  overlay,
  padding,
  refreshable,
  rotationEffect,
  scrollContentBackground,
  scrollDismissesKeyboard,
  scrollEdgeEffectStyle,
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
import { type ListScopes, ScopeControl } from "./button.js";
import { FloatingRoomRow } from "./floating-action.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, type MarkLook } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import {
  dropLink,
  floatingFieldRoom,
  headerMenu,
  holdsPlace,
  rowHeard,
  rowMinHeight,
  sideMargins,
  stackScrollEdge,
} from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import type { LongPressGroup } from "./list-row.js";
import { Avatar, RepositoryPicture, ToneGlyph } from "./marks.js";
import { type ListNarrowing, NewAbovePill, useListNewAbove } from "./new-above.js";
import { OFFLINE_READ, useServiceReached } from "./offline-read-model.js";
import { ProblemLine } from "./problem-line.js";
import { useRollingCount } from "./rolling-count.js";
import { menuPressAt, menuTree } from "./row-menu-model.js";
import {
  RowChoosingContext,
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
import { Text } from "./text.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LEAD_COLUMN,
  type LeadColumn,
  MARK_SIZE,
  PRESS_SIZE,
  READING_WIDTH,
  ROW_INSET,
  ROW_MIN_HEIGHT,
  SPACE,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { type SwitcherWorkspace, WorkspaceTile } from "./workspace-tile.js";

/** Nothing narrowing a list's rows. */
const NO_NARROWING: ListNarrowing = [];

/** Whether a foldable section stands open, in VoiceOver's own words for a disclosure. */
const FOLD_HEARD = { OPEN: "Expanded", SHUT: "Collapsed" } as const;

/** FNV-1a's 32-bit offset and prime, and the character `orderOf` puts between two ids so `ab`,`c` and `a`,`bc` differ. */
const FNV = { OFFSET: 0x811c9dc5, PRIME: 0x01000193, SEPARATOR: 0x1f } as const;

/** What a press on a foldable section's header is heard to do. */
const FOLD_HINT = "Shows or hides the rows it holds";

/** How far the fold chevron stands turned, in degrees: down while the section stands open, and a quarter turn back to point at its title while folded, as Mail's mailboxes and Files' sidebar turn theirs. */
const FOLD_TURN = { OPEN: 0, FOLDED: -90 } as const;

/** The least a section's + answers a press across, in points: Apple's least target, wider than it draws so a finger finds it beside the header's small words. */
const ADD_TARGET = { WIDTH: PRESS_SIZE, HEIGHT: PRESS_SIZE } as const;

/** The lines a head in the system's sidebar list takes: one, cut short, as the sidebar's own labels stand, but at an accessibility size, where its words wrap rather than cut to a letter or two. */
const SIDEBAR_HEAD_LINES = { STANDARD: 1, ACCESSIBILITY: 3 } as const;

/**
 * How a section's header stands. A caption, small and muted with its count,
 * as Linear's and Cursor's groups stand, heads a form's, a page's, or a
 * list's section of rows laid out otherwise. A group, as Home's sections
 * stand, heads rows on a row's lead column (`TaskRow`'s, `MARK_SIZE.LEAD`
 * wide past `inset.lead`): its glyph in that column, its title in the body
 * style in bold where the rows' titles start, its count muted after it, and
 * its fold chevron at its end, parted from the group above it by a
 * full-width hairline with a section's gap over it (`PartedSections`).
 */
export const SECTION_LOOK = {
  CAPTION: "caption",
  GROUP: "group",
} as const;

export type SectionLook = (typeof SECTION_LOOK)[keyof typeof SECTION_LOOK];

/** A plain list's header's own space above and below its words, as the system's header stood them (10 pt, measured against main on the iPhone and the iPad), since the header sets its cell's insets itself; a group's head stands as tall as a row of one line, 44 pt, as its rows do. */
const HEADER_VERTICAL = {
  [SECTION_LOOK.CAPTION]: SPACE.ROW,
  [SECTION_LOOK.GROUP]: ROW_INSET.VERTICAL,
} as const satisfies Record<SectionLook, number>;

/**
 * How a list stands: plain rows on a screen of its own, as the panel's lists
 * stand rather than as grouped cards; a page of one thing's sections, such
 * as a task's, whose headers scroll away with their rows, as Reminders' and
 * Settings' do, rather than pinning to the bar as a long list's do, its rows
 * still plain on the ground.
 */
export const LIST_LOOK = {
  PLAIN: "plain",
  DETAIL: "grouped",
  /** An iPad's own sidebar, the system's sidebar list, so it keeps the system's sidebar metrics, keyboard focus and arrow keys, and pointer hover. */
  SIDEBAR: "sidebar",
} as const;

export type ListLook = (typeof LIST_LOOK)[keyof typeof LIST_LOOK];

/**
 * How a drag over a list takes the keyboard down: following the finger
 * down off the screen while the rows scroll, as Mail's and Settings' results
 * keep a search's keyboard up under a drag up, or at once as a drag starts,
 * as a page whose own rows hold the field it raised puts it away.
 */
export const LIST_KEYBOARD = {
  FOLLOWS_DRAG: "interactively",
  GOES_ON_DRAG: "immediately",
} as const;

type ListKeyboard = (typeof LIST_KEYBOARD)[keyof typeof LIST_KEYBOARD];

/** The look of the list a section stands in, so a page's section clears the grouped style's row fill; none outside a `RowList`, such as a form's. */
const ListLookContext = createContext<ListLook | undefined>(undefined);

/** Whether a group stands above this one in its `PartedSections`, so its head is parted from it by a hairline; none outside one, and the first, stand unparted. */
const SectionPartedContext = createContext(false);

/**
 * A list's Select mode, as Mail's: the rows chosen, by their ids, and what is
 * called with every row chosen as a person ticks one, or drags two fingers
 * down a run of them.
 */
export type RowChoosing = {
  readonly chosen: readonly string[];
  readonly onChoose: (ids: readonly string[]) => void;
};

/** What a pick list hands the native list between taps: no row, one array kept so a render that hands it again changes nothing. */
const NO_PICK_ECHO: readonly string[] = [];

/**
 * A list a tap picks rows in rather than opening them, as iOS's own pick
 * lists check choices: the rows picked, by their ids, and what a tap on a
 * row calls with its id, which picks it or takes the pick back. Each picked
 * row stands the copper check at its end (`PickedCheck`), every other row
 * keeping its room, so the rows keep their own columns, unlike Select
 * mode's edit mode, which sets every row in past a round check.
 */
export type RowPicking = {
  readonly picked: readonly string[];
  readonly onPick: (id: string) => void;
};

type RowListProps = {
  readonly look: ListLook;
  /** The id of the row drawn selected, such as the thread a split view's detail shows. */
  readonly selected?: string | undefined;
  /** Called with the id of the row a person picked. */
  readonly onSelect?: ((id: string) => void) | undefined;
  /** What a pull down the list reads again, its spinner standing until it settles; none where a pull reads nothing. */
  readonly onRefresh?: (() => Promise<void>) | undefined;
  /** Its Select mode, while it stands in one; none for a list a tap opens rows in. */
  readonly choosing?: RowChoosing | undefined;
  /** What a tap picks, where a tap picks rows rather than opening them (`RowPicking`); none for a list a tap opens rows in. */
  readonly picking?: RowPicking | undefined;
  /** What a search typed, whose words each row's title sets in bold; none for a list no search found. */
  readonly searched?: string | undefined;
  /** What stands above everything else in it, such as a `PermissionAsk`, scrolling away with the rows; none where nothing does. */
  readonly lead?: ReactNode | undefined;
  /** The scopes it lists under, standing as its first row so they scroll away with the rows; none where it has none. */
  readonly scopes?: ListScopes | undefined;
  /** A second row of scopes under its first, narrowing what the scope chosen there lists, as the panel's Automations page stands Runs shown beside its tabs; none where nothing narrows it. */
  readonly narrowing?: ListScopes | undefined;
  /** What the list says while it holds no rows, such as an `EmptyState` saying why; none while it holds rows. */
  readonly empty?: ReactNode | undefined;
  /**
   * Starts its Select mode with the rows the system ticked, where it has one:
   * iPadOS lets a list whose selection is a set tick several rows with no
   * edit mode of ours, by a two-finger drag, a pointer's ⌘ or Shift click,
   * or the keyboard, and the iPhone by a two-finger drag down the list, as
   * Mail's starts Select. None for a list with no Select mode.
   */
  readonly onChooseStart?: ((ids: readonly string[]) => void) | undefined;
  /** Whether its rows stand still on the screen as rows land above them (`holdsPlace`), for a list that grows at its top while it is read, such as the Inbox. */
  readonly holdsRows?: boolean | undefined;
  /** Whether a search field stands in the bar over it (`hideWhenScrolling` off), as a pull request's Find a file does, so its top edge is the system's hard one, which hides the rows scrolled under the field's glass where the soft one let their words show through in dark. */
  readonly searchStands?: boolean | undefined;
  /**
   * How a drag over it takes the keyboard down (`LIST_KEYBOARD`): following
   * the finger where none is said, as a search's results do, or at once
   * where a field in its own rows raised the keyboard, as a task's
   * description does, so a drag of the page puts it away and leaves the
   * field, as Notes' and Notion's editing ends with the keyboard.
   */
  readonly keyboard?: ListKeyboard | undefined;
  /**
   * The rows it lists, by their keys, first to last, newest first, where rows
   * land at its top while the reader reads further down, as a page of runs or
   * tasks does: it holds its rows still as they land (`holdsRows`, on iOS 27)
   * and floats the amber "↑ N new" over its top until the reader goes up
   * (`useListNewAbove`, `NewItemsPill`), a change of `narrowing` counting
   * none. None where nothing lands there.
   */
  readonly newAbove?:
    | {
        readonly keys: readonly string[];
        readonly narrowing: ListNarrowing;
        /** The rows it draws of those, where folds hide some; every row where none is handed. */
        readonly shown?: readonly string[] | undefined;
      }
    | undefined;
  readonly children: ReactNode;
};

/**
 * A number standing for the rows' ids in their order, FNV-1a over each id's
 * characters with a separator between ids, so it changes when a row comes,
 * goes, or moves, and holds while the same rows only redraw.
 */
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

/**
 * The rows a two-finger drag chose: the selection the system reports, but
 * for the row that stood open before the drag, which a list keeping a
 * selection, such as an iPad's list column, still holds as it enters edit
 * mode, so Select mode starts with only the rows the drag passed over.
 */
function dragChosen(
  selection: readonly (string | number)[],
  open: string | undefined,
): readonly string[] {
  return selection.filter(Predicate.isString).filter((id) => id !== open);
}

/** The one row a SwiftUI `List` selection names, where it names one. */
function selectedId(selection: readonly (string | number)[]): string | undefined {
  const first = selection[0];

  return Predicate.isString(first) ? first : undefined;
}

/** What a list paints under itself: the brand's ground, never the system's grays. */
function listGround(colors: BrandColors): readonly ModifierConfig[] {
  return [background(colors.GROUND)];
}

/**
 * The one row a list with nothing to show holds: its empty state, on the
 * list's ground with no hairline, at least three quarters of the list's height
 * tall so it stands near the middle without making the list scroll. Note that it
 * stands inside the list rather than over it, because SwiftUI's words and
 * glyphs take a touch, so a pull begun on the state's title stopped there
 * when it stood over the list; inside it, a pull anywhere scrolls the list.
 */
function EmptyRow({ children }: { readonly children: ReactNode }) {
  // Note that ¾ of the list's height is the row's least, not its height: a clear spacer stands that tall behind the state, and the stack takes the taller of the two, so at the accessibility sizes in a short window the state grows past it and the list scrolls to its foot rather than squeezing it.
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

/**
 * A list's scopes as its first row: the system's control on the list's own
 * ground, edge to edge with no hairline, so the rows scroll up under the bar
 * with it, as Mail's categories do, and a pull reads again from above it.
 */
function ScopeRow({ scopes }: { readonly scopes: ListScopes }) {
  const colors = useColors();

  return (
    <HStack
      modifiers={[
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowBackground(colors.GROUND),
        listRowSeparator("hidden"),
      ]}
    >
      <ScopeControl {...scopes} />
    </HStack>
  );
}

/**
 * A list of `ListRow`s, each picked by its id. Note that a list on a screen
 * of its own keeps no selection, since a pick pushes the row's own screen and
 * the row should not stand selected on the way back. A plain list wider than
 * the reading width stands its rows in a centered column of that width, as
 * iOS's readable content guide stands a page, so a pull request's page across
 * a landscape iPad reads as a column rather than rows 1,400 pt long. Note
 * that the column is the list's content margins (`sideMargins`, SwiftUI's
 * `contentMargins` through the app's own module), never a
 * frame, so the list keeps the whole width and a drag, a trackpad or a pull
 * to refresh in the ground beside the column scrolls it, as Mail's and
 * Settings' do; `listSectionMargins` moved no plain list's rows. In
 * Select mode the list stands in SwiftUI's own edit mode, as Mail's Select
 * does: a round check leads each row, a tap ticks it rather than opening it,
 * two fingers dragged down tick a run, and the rows' swipes step aside, as
 * the system's do. A list that can start Select mode hands SwiftUI its edit
 * mode as a binding, so two fingers dragged down it start Select mode as
 * they do in Mail. A list with
 * nothing to show still stands, its empty state its one row, as iOS stands
 * its content-unavailable view in a list's place, so a pull still reads it
 * again and the state's own press, such as Try again, still takes a tap.
 */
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
  narrowing,
  empty,
  onChooseStart,
  holdsRows = false,
  searchStands = false,
  keyboard = LIST_KEYBOARD.FOLLOWS_DRAG,
  newAbove,
  children,
}: RowListProps) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const searchedWords = useMemo(() => searchTokens(searched ?? ""), [searched]);
  const [width, setWidth] = useState(0);
  // Note that a page's grouped list stands in the reading column too, as a plain one does.
  const sides = Math.max(0, (width - READING_WIDTH) / 2);
  // Whether a two-finger drag started Select mode before the list was drawn in it.
  const dragged = useRef(false);
  const chooses = choosing !== undefined;
  const sidebar = look === LIST_LOOK.SIDEBAR;
  const picked = useContext(RowPickContext);

  const landed = useListNewAbove(
    newAbove?.keys,
    newAbove?.narrowing ?? NO_NARROWING,
    newAbove?.shown,
  );

  const holds = holdsRows || newAbove !== undefined;

  // Note that a pick list hands the list the row just tapped for one render and then none, because the native list keeps its own selection and lets it go only when the selection it is handed changes, so a second tap on the same row, or a tap on a row unpicked elsewhere, never reached the holder while it was handed none throughout.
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

  // Note that a list in Select mode draws no row as the open one and reads nothing on a pull, since its checks say what is chosen and a pull there would read the rows from under them.
  // Note that the list is drawn anew as the way up to rows landed above is pressed (`useListNewAbove`'s `drawn`), since a `List` takes no scroll of ours and stands at its top as it is drawn.
  const list = (
    <List
      key={landed.drawn}
      selection={
        choosing !== undefined
          ? [...choosing.chosen]
          : picking !== undefined
            ? [...pickEcho]
            : selected === undefined
              ? []
              : [selected]
      }
      // Note that the edit mode stands as a binding only where a drag may start Select mode, so a list without one keeps the plain environment value below.
      {...(onChooseStart === undefined
        ? {}
        : {
            editing: chooses,
            onEditingChange: (editing: boolean, selection: readonly (string | number)[]) => {
              if (!editing || chooses) return;

              dragged.current = true;
              onChooseStart(dragChosen(selection, selected));
            },
          })}
      onSelectionChange={(selection, editing) => {
        if (choosing !== undefined) {
          choosing.onChoose(selection.filter(Predicate.isString));

          return;
        }

        // Note that a pick list holds no selection of the system's, so each tap reports its one row, which the holder picks or lets go.
        if (picking !== undefined) {
          const id = selectedId(selection);

          if (id === undefined) return;
          setPickEcho([id]);
          picking.onPick(id);

          return;
        }

        const ids = selection.filter(Predicate.isString);

        // Note that a row ticked while the system holds the list in edit mode (a two-finger drag, which may tick its first row before the edit mode's own event lands), the rows ticked after it, and several rows the system ticks at once choose rather than open, as Mail's do, rather than read as a tap on the first.
        if (onChooseStart !== undefined && (editing || dragged.current)) {
          onChooseStart(dragChosen(selection, selected));

          return;
        }

        if (onChooseStart !== undefined && ids.length > 1) {
          onChooseStart(ids);

          return;
        }

        const id = selectedId(selection);

        if (id === undefined || onSelect === undefined) return;
        picked?.();
        onSelect(id);
      }}
      modifiers={[
        listStyle(look),
        scrollContentBackground("hidden"),
        // Note that the system's sidebar list paints no ground of ours, so it stands clear on the sidebar's glass.
        ...(sidebar ? [] : listGround(colors)),
        onGeometryChange(({ width: next }) => setWidth(next)),
        ...(sides > 0 ? [sideMargins(sides)] : []),
        // Note that a row stands on its own padding down to a press's height rather than on iOS 26's taller least row; the sidebar keeps the system's sidebar metrics.
        ...(sidebar ? [] : [rowMinHeight(ROW_MIN_HEIGHT)]),
        // Note that a page's sections stand as close as the system lets them, since its small headers already part them.
        ...(look === LIST_LOOK.DETAIL ? [listSectionSpacing("compact")] : []),
        // Note that a drag lowers the keyboard a search raised as the finger takes it down, as Mail's and Settings' lists of results do, so a drag scrolls the rows rather than only lowering the keyboard; a page whose own field raised it puts it away as a drag starts (`keyboard`), since a drag up never reaches the keyboard and left the field holding it.
        scrollDismissesKeyboard(keyboard),
        // Note that the rows scroll clear of a search field standing on the keyboard over the list's foot, as the system's search tabs' rows do, which the keyboard's own inset leaves behind the field.
        floatingFieldRoom(),
        // Note that the stack's bar follows the list, so a tab root's large title collapses as it scrolls. Its top edge effect is the system's automatic one, as the HIG asks: soft where nothing pins, and the more opaque edge under a plain list's pinned section header, which the system draws attached to the bar, as Contacts' and Music's are. A forced soft edge left a pinned header standing over the rows under it.
        stackScrollEdge(),
        ...(searchStands ? [scrollEdgeEffectStyle("hard", "top")] : []),
        ...(holds ? [holdsPlace()] : []),
        ...(newAbove === undefined ? [] : [landed.scroll]),
        ...(onRefresh === undefined || choosing !== undefined ? [] : [refreshable(onRefresh)]),
        // Note that a ticked check is what the reader chose, so Select mode tints it copper, as Mail's checks take its accent, where the screen's ink drew a pale disc in dark.
        ...(choosing === undefined ? [] : [tint(colors.ACCENT)]),
        ...(choosing === undefined || onChooseStart !== undefined
          ? []
          : [environment("editMode", "active")]),
        // Note that Select mode comes and goes on the system's spring, its checks sliding in beside the rows as Mail's do rather than standing there at once; with Reduce Motion on they stand at once, as the system's own lists do.
        ...(reduceMotion ? [] : [animation(Animation.default, chooses)]),
      ]}
    >
      <ListLookContext value={look}>
        <RowSystemLookContext value={sidebar}>
          <RowOpenContext value={onSelect}>
            <RowSelectedContext value={choosing === undefined && !sidebar ? selected : undefined}>
              <RowSidebarPickedContext value={sidebar ? selected : undefined}>
                {/* Note that Select mode leaves the lead out too, since the rows chosen are what the screen acts on then. */}
                {lead === undefined || choosing !== undefined ? null : lead}
                {/* Note that Select mode leaves the scopes out, since the rows chosen are the scope's and the edit mode would lead the scopes' row with a check of its own. */}
                {scopes === undefined || choosing !== undefined ? null : (
                  <ScopeRow scopes={scopes} />
                )}
                {narrowing === undefined || choosing !== undefined ? null : (
                  <ScopeRow scopes={narrowing} />
                )}
                <RowSearchedContext value={searchedWords}>
                  <RowChoosingContext value={choosing !== undefined}>
                    <RowPickedContext value={pickedIds}>{children}</RowPickedContext>
                  </RowChoosingContext>
                </RowSearchedContext>
                {empty === undefined ? null : <EmptyRow>{empty}</EmptyRow>}
                {/* Note that a round floating over the list leaves its room under the last row, so the row scrolls clear of it. */}
                <FloatingRoomRow />
              </RowSidebarPickedContext>
            </RowSelectedContext>
          </RowOpenContext>
        </RowSystemLookContext>
      </ListLookContext>
    </List>
  );

  if (newAbove === undefined) return list;

  // Note that the pill stands over the list rather than in it, so it moves no row as it comes and goes.
  return (
    <Overlay alignment="top">
      {list}
      <Overlay.Content>
        <NewAbovePill count={landed.count} onShow={landed.onShow} />
      </Overlay.Content>
    </Overlay>
  );
}

/**
 * Groups one under another in a list, each after the first parted from the
 * one before by a hairline across the list with a section's gap above it
 * (`SECTION_LOOK.GROUP`'s heads), as Home's groups stand, so the list's
 * first group stands under its title with no rule over it. Note that a
 * child standing as nothing is left out of the count, so the first group
 * drawn is the one left unparted; a section that may draw nothing is
 * handed in only while it draws. A run nested in another starts a count of
 * its own, so the groups under a head of their own, such as My tasks, stand
 * right under it with no rule over the first.
 */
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

type RowForEachProps<Item> = {
  /** The rows' items, in the order they stand: the same array until they change, since a new one resets every row the list holds. */
  readonly data: readonly Item[];
  /** Each item's row id, the one its row is picked by and tagged with, unique in the list. */
  readonly keyOf: (item: Item) => string;
  /** Draws one item's row. */
  readonly children: (item: Item) => ReactElement;
  /** Called with whether the run's last row stands on the screen, as `@repo/ui`'s `VirtualRows` tells its end: as it comes and goes, and again each draw while it stands, so a caller reading older rows in at the end hears that a page drew nothing new; none where nothing listens. */
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
};

/**
 * A run of rows inside a `RowList` or a `ListSection`, of any length, as
 * `UITableView` draws one: only the rows near the screen are mounted, each
 * reused for another item as the list scrolls (`List.ForEach`'s recycling).
 * Note that every list whose length the reader's data sets goes through
 * this, because mounting every row at once blocks the main thread past the
 * watchdog on a long Inbox: each Expo view pays its own reflection as it is
 * made. A recycled row keeps a `useState` of the item it drew before, so a
 * row drawn here holds no state of its own; its caller holds it by id.
 */
export function RowForEach<Item>({ data, keyOf, children, onAtEnd }: RowForEachProps<Item>) {
  const reduceMotion = useReduceMotion();
  const last = data.at(-1);
  const lastKey = last === undefined ? undefined : keyOf(last);

  // Note that a row that comes, goes, or moves slides the rows around it into place, as Mail's list does when a message is archived, rather than the list redrawing in its new order at once; with Reduce Motion on the rows stand in their new places at once, as the system's own lists do.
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

/**
 * A run's last row, which tells its run's caller whether it stands on the
 * screen: as the system shows it and lets it go, and again each draw while
 * it stands. Note that it wraps only the last row, keyed by it, so a row
 * that stops being last, or is recycled for another, is let go (`RowForEach`)
 * and tells that the end went, and the new last tells only once the system
 * shows it; and that it tells again on each draw while it stands, because
 * the system shows a row once, and a page of older rows that drew none where
 * the reader stands moves nothing that would show it again.
 */
function RunEnd({
  onAtEnd,
  children,
}: {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly children: ReactElement;
}) {
  const [shown, show] = useState(false);

  // Note that the end told shown is told gone as the system lets the row go, or as it stops being the run's last and is let go itself.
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

/** Whose a section's rows are, as its header's picture: a workspace, by its tile, or a person, by their photo or their letter. */
type SectionOwner =
  | { readonly workspace: SwitcherWorkspace }
  | {
      readonly person: {
        readonly name: string;
        readonly picture?: string | undefined;
      };
    };

type ListSectionProps = {
  /** The words heading the section, small and muted. */
  readonly title?: string | undefined;
  /** How many rows it holds, drawn after its title in a lighter ink. */
  readonly count?: number | undefined;
  /** A glyph in its tone before the count, saying how what it counts went, such as checks failing. */
  readonly mark?: MarkLook | undefined;
  /** What the group is, before its title in the muted ink, as the panel's sidebar leads a section with its icon and a repository with its own mark; none where the words say it alone. */
  readonly glyph?: Glyph | undefined;
  /** The color a section's member chose its glyph in, which it wears as the panel's sidebar draws it; the muted ink where none. */
  readonly glyphColor?: TaskSectionIconColor | undefined;
  /** The emoji a section's member chose as its icon, drawn as words in the glyph's place, as the panel's sidebar draws it. */
  readonly emoji?: string | undefined;
  /** The repository, `owner/name`, whose owner's picture stands in the glyph's place, as the panel's sidebar leads a repository's group; the glyph stands in until it draws. */
  readonly repository?: string | undefined;
  /** Whose the group's rows are, their picture in the glyph's place: a workspace's tile, or a person's photo or letter, as the panel's Automations groups lead with their owner. */
  readonly owner?: SectionOwner | undefined;
  /** The lead column its rows' marks stand in (`LEAD_COLUMN`: a task's row's, or a form's row's such as an automation's), so its header's mark stands centered in the same column, the column kept where it has no mark, and its title where theirs start; none for rows laid out otherwise, whose header keeps its glyph beside its title. */
  readonly leadColumn?: LeadColumn | undefined;
  /** How its header stands: a small muted caption, or a group's head (`SECTION_LOOK`); a caption where none is given. */
  readonly look?: SectionLook | undefined;
  /** Whether a press on its header folds it in place, a chevron at the header's end. */
  readonly foldable?: boolean | undefined;
  /** Whether a foldable section stands folded, where its screen holds that across a change of layout; it holds its own where none is given. */
  readonly folded?: boolean | undefined;
  /** Called with whether a press folded the section, where its screen holds `folded`. */
  readonly onFold?: ((folded: boolean) => void) | undefined;
  /** A line under the section, in the system's footnote. */
  readonly footer?: string | undefined;
  /** What the footer says: a note on the section, in the footnote's own ink, or why a send did not go, as every refusal reads (`ProblemLine`) and told to VoiceOver at once. */
  readonly footerTone?: FooterTone | undefined;
  /** A link at the end of a note's footer, such as a privacy policy, which the system opens; none on a failure, whose words are only why. */
  readonly footerLink?: FooterLink | undefined;
  /** Called with the link a row dragged onto the header carries (`RowFrame`'s `link`), such as a task's to move it into the section; the header takes no drop where none is given. */
  readonly onDropLink?: ((url: string) => void) | undefined;
  /** How many of what it holds are finished of all of them, drawn as `2/5` in the count's place, such as a task's sub-tasks. */
  readonly progress?: SectionProgress | undefined;
  /** What a + at the header's end adds to the section, such as New sub-task; none where it adds nothing. */
  readonly add?: SectionAdd | undefined;
  /** What a Show all at the header's end opens: every row the section holds a few of, as a search's section under All; none where it holds them all. */
  readonly more?: SectionWordsAct | undefined;
  /** An act on the whole section in words at the header's end, as Edit edits a task's description, as Notes' and Reminders' sections end; none where the section offers none. */
  readonly act?: SectionWordsAct | undefined;
  /** What a long press on its header offers, as the panel's right-click on a sidebar section's header offers it, such as Rename or Mark all as read; none where it offers nothing. */
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly children: ReactNode;
};

/** Words at a section header's end that act, such as Show all or Edit: the words it draws, the words it is heard by, and what it does. */
type SectionWordsAct = {
  readonly label: string;
  /** What it is heard as, naming what it shows: "Show all 12 tasks". */
  readonly heard: string;
  readonly onPress: () => void;
};

/** How many of a section's rows are finished of all of them, and the words a reader hears in the figures' place. */
type SectionProgress = {
  readonly done: number;
  readonly total: number;
  /** What the figures count, heard whole: "1 of 3 sub-tasks finished". */
  readonly heard: string;
};

/** One act a section's + offers, such as New sub-task. */
type SectionAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
};

/** What a section's + offers: one act, pressed at once and heard by its words, or several in the system's menu, heard by `label`. */
type SectionAdd = {
  /** What the + is heard as where it opens a menu: "Add sub-task". */
  readonly label: string;
  readonly acts: readonly SectionAct[];
};

/**
 * One number for a section's done and total figures, which changes when
 * either does, so `2/5` rolls on to `2/6` as a sub-task is added and not
 * only to `3/5` as one is finished: Cantor's pairing, unique to each pair of
 * whole numbers. Note that the figures stand in one `Text`, heard as one,
 * so one animation keys on both.
 */
function progressKey({ done, total }: SectionProgress): number {
  return ((done + total) * (done + total + 1)) / 2 + total;
}

/**
 * A section's header: its title, and in a caption its count, then at its
 * trailing end its fold chevron where it folds, as its look
 * (`SECTION_LOOK`) stands them. Past the accessibility sizes its title takes
 * the header's whole width, and its count and chevron stand on a line under
 * it, as a row's end stands under its title there, so a narrow column wraps
 * the title between its words rather than breaking one letter by letter
 * ("Man/ager/s"); a head in the system's sidebar list stands its count
 * under its title too (`countUnder`), the system drawing its chevron.
 */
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
  /** Whether it heads a section of the system's sidebar list, which sets its words in the system's own sidebar header and draws the fold's chevron itself. */
  readonly sidebar: boolean;
  readonly folded: boolean | undefined;
  /** Whether a + stands over the header's trailing end (`ListSection`), whose room the line under the title keeps clear past the accessibility sizes. */
  readonly endRoom: boolean;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const reduceMotion = useReduceMotion();
  const stacked = useAccessibilitySize();
  const group = look === SECTION_LOOK.GROUP;
  // Note that a head in the system's sidebar list leads in the sidebar's one column, as its rows do (`RowHead`), so its glyph stands centered on theirs and its title starts where theirs do.
  const leadColumn = sidebar && ownColumn !== undefined ? LEAD_COLUMN.SIDEBAR : ownColumn;
  const chevron = useScaledSize(MARK_SIZE.FOLD);
  const leadSize = group ? MARK_SIZE.SECTION_GLYPH : (leadColumn?.mark ?? MARK_SIZE.GLYPH - 2);
  const glyphSize = useScaledSize(leadSize);
  const leadWidth = useScaledSize(leadColumn?.width ?? MARK_SIZE.LEAD);
  const rolling = useRollingCount(progress === undefined ? (count ?? 0) : progressKey(progress));
  const textStyle = group ? TYPE_ROLE.SECTION_HEAD : TYPE_ROLE.GROUP_HEADER;

  const lead =
    owner !== undefined ? (
      // Note that the picture is hidden, since the title beside it names the owner already.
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
      // Note that a sidebar head's glyph stands at a place's glyph's size, the row title's, at the medium scale, since the system's sidebar header draws its images at the large scale, which stood a head's pin half again as tall as the places' glyphs above it; and in the head's own ink, but where its member chose a color.
      <Image
        {...glyphImage(glyph)}
        {...(sidebar ? {} : { size: glyphSize })}
        {...(glyphColor !== undefined
          ? { color: sectionInk(glyphColor, dark) }
          : sidebar
            ? {}
            : { color: colors.TEXT_MUTED })}
        modifiers={[
          ...(sidebar ? [font({ textStyle: TYPE_ROLE.ROW_TITLE }), imageScale("medium")] : []),
          accessibilityHidden(),
        ]}
      />
    );

  // Note that a sidebar head's count stands in the head's own style and ink, the system header's, as its title does.
  const figureLook = sidebar
    ? [font({ textStyle: TYPE_ROLE.SIDEBAR_HEAD }), monospacedDigit()]
    : [font({ textStyle }), monospacedDigit(), foregroundStyle(colors.TEXT_MUTED)];

  const figures =
    progress !== undefined ? (
      <Text modifiers={[...figureLook, accessibilityLabel(progress.heard), ...rolling]}>
        {`${progress.done}/${progress.total}`}
      </Text>
    ) : count === undefined ? null : (
      <Text modifiers={[...figureLook, ...rolling]}>{String(count)}</Text>
    );

  // Note that a sidebar head's words stand as the system's own sidebar header stands them, as Mail's and Files' heads do: in its style and weight, the body's regular (`TYPE_ROLE.SIDEBAR_HEAD`), set in the app's face, and in its secondary ink, which the system gives it; on one line cut short rather than wrapped but at an accessibility size, so its count and + keep their column.
  const words = (
    <Text
      modifiers={
        sidebar
          ? [
              font({ textStyle: TYPE_ROLE.SIDEBAR_HEAD }),
              lineLimit(stacked ? SIDEBAR_HEAD_LINES.ACCESSIBILITY : SIDEBAR_HEAD_LINES.STANDARD),
            ]
          : [
              font({ textStyle, weight: group ? "bold" : "medium" }),
              foregroundStyle(group ? colors.TEXT : colors.TEXT_MUTED),
            ]
      }
    >
      {title}
    </Text>
  );

  // Note that at an accessibility size a sidebar head's count stands under its title, as a row's end stands under its title there, so the title keeps the room its words wrap in rather than breaking a word letter by letter.
  const countUnder = sidebar && stacked;

  const chevronMark =
    folded === undefined ? null : (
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
  ];

  if (stacked && !sidebar) {
    // Note that the line under the title starts where the title does, past what leads it, and stands as tall as the + over its end, so the + never reaches up beside the title's last line.
    const under =
      leadColumn !== undefined
        ? leadWidth + SPACE.ROW
        : lead === null
          ? 0
          : glyphSize + GLYPH_GAP.REGULAR;

    const endLine = toned !== null || figures !== null || chevronMark !== null || endRoom;

    // Note that the stacked header takes the column's whole width, as the row it stands in does, so its press answers across its blank run even with no line under its title, and its title wraps at that width.
    return (
      <VStack
        alignment="leading"
        spacing={SPACE.TIGHT}
        modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }), ...whole]}
      >
        <HStack spacing={leadColumn === undefined ? GLYPH_GAP.REGULAR : SPACE.ROW}>
          {leadColumn === undefined ? (
            lead
          ) : (
            <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>
          )}
          {words}
        </HStack>
        {endLine ? (
          <HStack
            spacing={GLYPH_GAP.REGULAR}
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

  // Note that the header's whole row takes a press, its blank run after the count among it, since a plain button otherwise answers only where it draws.
  // Note that the header is heard as one heading, its title and count together, so VoiceOver's Headings rotor moves from section to section.
  return (
    <HStack spacing={GLYPH_GAP.REGULAR} modifiers={whole}>
      {/* Note that over rows on a lead column, what leads the title stands centered in that column and the title past it where a row's title starts, so a header's icon and words line up with its rows' marks and titles at every text size; a header with no mark, such as My tasks, keeps the column empty, so its title still starts where its rows' do. */}
      <HStack spacing={leadColumn === undefined ? GLYPH_GAP.REGULAR : SPACE.ROW}>
        {leadColumn === undefined ? (
          lead
        ) : (
          <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>
        )}
        {countUnder ? (
          <VStack alignment="leading" spacing={SPACE.TIGHT / 2}>
            {words}
            {figures}
          </VStack>
        ) : (
          words
        )}
      </HStack>
      {toned}
      {/* Note that a sidebar head's count stands at its end, in the trailing column its rows' counts stand in, before its + and the system's chevron, as Notes counts a folder before its chevron. */}
      {sidebar ? <Spacer /> : null}
      {countUnder ? null : figures}
      {sidebar ? null : <Spacer />}
      {/* Note that the fold chevron stands at the header's trailing end, as Mail's mailboxes, Files' sidebar and Reminders' groups fold, and as a parent row's disclosure stands its own. It is one glyph turned as the section folds, as Mail turns its own, so the turn reads as motion and no frame of it stands between two glyphs, where swapping the open glyph for the folded one crossfaded them. */}
      {chevronMark}
    </HStack>
  );
}

/**
 * A section's + at its header's end, in the muted ink, as Reminders' and
 * Linear's groups add: one act pressed at once, or the system's menu of
 * several. It stands beside the header rather than inside it, so VoiceOver
 * hears it apart from the heading, and borderless, so it takes only its own
 * press.
 */
function SectionAddButton({
  add,
  sidebar = false,
}: {
  readonly add: SectionAdd;
  /** Whether it stands in a head of the system's sidebar list, centered in its slot between the count and the system's chevron, rather than on the head's trailing edge. */
  readonly sidebar?: boolean | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const [only, ...rest] = add.acts;

  if (only === undefined) return null;

  // Note that the target's frame and shape stand on the glyph, the button's label, since a borderless button or a menu answers only where its label is hit.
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

/**
 * The room a sidebar head's + takes: under its +, which stands over it, and
 * kept where the head adds nothing, so its count stands in the column the
 * counts of heads with a + stand in. Its height is none, so the head stands
 * its words' height. Never heard or pressed.
 */
function SectionAddRoom() {
  return (
    <Spacer modifiers={[frame({ width: ADD_TARGET.WIDTH, height: 0 }), accessibilityHidden()]} />
  );
}

/**
 * What a section's footer says: a note on it, a failure, as a form says a
 * send that did not go under its field, or a read that failed, said as a
 * failure while the phone reaches the service and, while it does not, as
 * the quiet note that the section is there once back online, since the
 * app's one offline notice already said why (`ServiceReached`).
 */
export const FOOTER_TONE = {
  NOTE: "note",
  FAILURE: "failure",
  READ_FAILED: "read-failed",
} as const;

export type FooterTone = (typeof FOOTER_TONE)[keyof typeof FOOTER_TONE];

/** A link a section's footer ends with: its words, and the web address the system opens on a tap. */
type FooterLink = {
  readonly label: string;
  readonly address: string;
};

/** A footer's tone where it says a refusal while one stands and a note otherwise: a failure while `refusal` holds words. */
export function footerToneOf(refusal: string | undefined): FooterTone {
  return refusal === undefined ? FOOTER_TONE.NOTE : FOOTER_TONE.FAILURE;
}

/** A section's footer: a note in the system's footnote ink, a read that failed while offline as that note (`FOOTER_TONE.READ_FAILED`), or a failure as every refusal reads, muted words led by the alert glyph in the attention ink rather than red words (`ProblemLine`), told to VoiceOver as it stands since it stands because something did not go. */
export function SectionFooter({
  words,
  tone,
  link,
}: {
  readonly words: string;
  readonly tone: FooterTone;
  readonly link?: FooterLink | undefined;
}) {
  const colors = useColors();
  const reached = useServiceReached();
  const offline = tone === FOOTER_TONE.READ_FAILED && !reached;
  const failure = tone === FOOTER_TONE.FAILURE || (tone === FOOTER_TONE.READ_FAILED && reached);
  useAnnounced(failure ? words : undefined, true);

  if (offline) return <Text>{OFFLINE_READ.title}</Text>;

  if (failure) return <ProblemLine text={words} />;

  if (link === undefined) return <Text>{words}</Text>;

  // Note that only the link is read as Markdown, so the note's own words stand as written; SwiftUI draws it in the tint, the accent here since the app's own tint is the text's ink, and opens it with the system's `openURL`, as a Settings footer's link opens.
  return (
    <Text modifiers={[tint(colors.ACCENT)]}>
      {`${words} `}
      <Text markdownEnabled>{`[${link.label}](${link.address})`}</Text>
    </Text>
  );
}

/**
 * Words at a section header's end that act, such as Show all, as Mail's and
 * Music's search sections end, or Edit: its words in the header's size, in
 * the ink rather than muted so it reads as a press, beside the header so
 * VoiceOver hears it apart from the heading.
 */
function SectionWordsButton({ more }: { readonly more: SectionWordsAct }) {
  const colors = useColors();

  // Note that the target's frame and shape stand on the words, the button's label, since a borderless button answers only where its label is hit.
  return (
    <Button
      onPress={more.onPress}
      modifiers={[buttonStyle("borderless"), accessibilityLabel(more.heard)]}
    >
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "medium" }),
          foregroundStyle(colors.TEXT),
          frame({ minHeight: ADD_TARGET.HEIGHT, alignment: "trailing" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        {more.label}
      </Text>
    </Button>
  );
}

/**
 * A section of a list or a form under a small muted header with its count,
 * as Linear's and Cursor's groups stand rather than the system's uppercase
 * caption, or, over rows on a row's lead column, under a group's head: its
 * glyph, its bold title, its count, and its fold chevron, parted from the
 * group above it in `PartedSections` by a hairline (`SECTION_LOOK`). A foldable section folds in place on a press of its header, its
 * chevron at its trailing end turning to say so; it opens unfolded. A header given `onDropLink`
 * takes a row dragged onto it, on an iPad, and hands on the row's link. A
 * header given `add` ends in a + that adds to the section, so an empty
 * section stands as its header alone rather than a list of add rows. A
 * header given `more` ends in a Show all that opens every row of a section
 * the list cut short, as Mail's search sections do, and one given `act`,
 * where it has no Show all, ends in the act's words, such as Edit. A header
 * given `menu` opens it on a long press, the system's menu with the fold as its tap, as the panel's
 * right-click on a sidebar section's header does. Its rows fold away and
 * come back with the system's default animation, or at once where the reader
 * reduces motion. Note that SwiftUI's own `Section(isExpanded:)` is not used,
 * because it folds only in a sidebar list, where the system draws its own
 * chevron at the header's end.
 */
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
  onDropLink,
  add,
  more,
  act,
  menu = [],
  children,
}: ListSectionProps) {
  const [own, setOwn] = useState(false);
  const look = useContext(ListLookContext);
  const sidebar = look === LIST_LOOK.SIDEBAR;
  // Note that in the system's sidebar list every headed section with no footer folds, one holding nothing yet included, as the sidebar's own sections stand their chevron whatever they hold, so its + stands in the column of the +s beside a chevron rather than past it; one with a footer, such as Managers' "No Managers yet.", stands still, since SwiftUI's folding section holds no footer.
  const folds = foldable || (sidebar && title !== undefined && footer === undefined);
  // Note that a section folding only because the sidebar stands its chevron keeps its own fold, still told to its caller, since a caller holds none for a section it hands as not foldable (My tasks with nothing under it hands `false`), which left the chevron turning while the section stood open.
  const folded = foldable ? (held ?? own) : own;
  const stacked = useAccessibilitySize();
  const parted = useContext(SectionPartedContext);
  const reduceMotion = useReduceMotion();
  const inset = useRowInset();
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  // Note that a header over rows on a lead column starts where that column does, so its mark stands centered on theirs; any other starts where a task's mark does.
  const headerLead = leadColumn === undefined ? inset.lead : inset.margin + leadColumn.gutter;

  const setFolded = (next: boolean) => {
    setOwn(next);
    onFold?.(next);
  };

  // Note that a header holding none shows no count, as Mail's groups stand, rather than a 0 beside its title.
  const shown = count === 0 ? undefined : count;
  const words = more ?? act;
  const loneAdd = add !== undefined && words === undefined;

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
        // Note that in the system's sidebar list the system draws the fold's chevron itself (`isExpanded`), so the head draws none.
        folded={folds && !sidebar ? folded : undefined}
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

  // Note that a header with a menu is the system's menu button, its primary action the fold, so a tap folds it and a long press opens its menu, as Reminders' and Files' headers do; SwiftUI's context menu on a list's section header never opened, its long press lost to the fold's button or dropped. The menu is built natively from the header's tree as it opens (`headerMenu`), and its VoiceOver Actions are read from the same tree (`rowHeard`), only while something reads them. The long press holds the header's title, never its +, Show all or Edit, which take their own presses.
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

  // Note that a lone + stands over the header's trailing end rather than beside it, so its 44 pt target lays out nothing and the header keeps its title's height, as a section with no + does; a press is taken across the whole of the overlay's own frame, where a target padded back to its glyph's height answered only inside it. The header keeps the +'s width clear at its end, so a long title or count at a large text size wraps before it rather than running under it. Past the accessibility sizes the + stands at the end of the line under the title, which keeps its room (`GroupHeader`'s `endRoom`), so the title has the whole width to wrap in. A section with words beside its +, such as Show all, stands them in a row after the header, since their width is the words'.

  // Note that in the system's sidebar list the + stands after the head's count, in a slot every counted head keeps, the + or its room alike, so the counts, the +s and the system's chevrons each stand in one column down the sidebar, as Mail's counts stand; at an accessibility size, where the count stands under the title, a head with no + keeps no room for one.
  // Note too that the + stands over its room rather than in the row, as the lone + stands elsewhere, so its 44 pt target lays out nothing and a head with a + stands as tall as one without.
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
        {addSlot}
      </HStack>
    ) : add === undefined && words === undefined ? (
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
        {add === undefined ? null : <SectionAddButton add={add} />}
      </HStack>
    );

  // Note that a page's grouped list fills each row with the system's card gray, so its sections clear it, standing their rows on the brand's ground as a plain list does.
  const modifiers = [
    ...(look === LIST_LOOK.DETAIL ? [listRowBackground("clear")] : []),
    ...(folds && !reduceMotion ? [animation(Animation.default, folded)] : []),
  ];

  // Note that a plain list's header pins under the bar as the system's do, its insets its own so its words line up with the rows', and paints no ground: the list's automatic top edge effect covers it and the rows scrolling under it, attached to the bar, where a ground of ours stood as a flat band over half-hidden rows. A page's grouped list never pins its headers.
  const edges = listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 });

  const padded = [
    padding({
      leading: headerLead,
      trailing: inset.margin,
      vertical: HEADER_VERTICAL[sectionLook],
    }),
    frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" as const }),
  ];

  // Note that a group's head under another group of its `PartedSections` is parted from it by a gap and a hairline across the list's whole width, the system's own divider in the rows' hairline ink, as Slack's Home parts its sections; the first group, and a caption, stand unparted. A head in the system's sidebar list keeps the system's own header insets and the sidebar's own gap between sections, as Mail's and Files' heads stand, with no rule of ours.
  const grounded =
    header === undefined || look === LIST_LOOK.DETAIL || sidebar ? (
      header
    ) : sectionLook === SECTION_LOOK.GROUP && parted ? (
      <VStack spacing={0} modifiers={[edges, padding({ top: SPACE.SECTION })]}>
        <Divider modifiers={[overlay({ color: colors.CHIP_EDGE })]} />
        <HStack modifiers={padded}>{header}</HStack>
      </VStack>
    ) : (
      <HStack modifiers={[edges, ...padded]}>{header}</HStack>
    );

  // Note that a folding section of the system's sidebar list folds as the sidebar's own sections do (`isExpanded`), the system standing its chevron at the head's trailing end and folding on its press as on the head's; a folding section there draws no footer, which SwiftUI's folding section holds none of.
  const expansion =
    sidebar && folds
      ? { isExpanded: !folded, onIsExpandedChange: (expanded: boolean) => setFolded(!expanded) }
      : {};

  return (
    <Section
      modifiers={modifiers}
      {...expansion}
      {...(grounded === undefined ? {} : { header: grounded })}
      {...(footer === undefined
        ? {}
        : { footer: <SectionFooter words={footer} tone={footerTone} link={footerLink} /> })}
    >
      {folds && folded ? [] : children}
    </Section>
  );
}
