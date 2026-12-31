import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Linking,
  Text as RawText,
  StyleSheet,
  type TextStyle,
  useColorScheme,
  View,
} from "react-native";
import { useAccessibilitySize, useAnnounced, useScaledSize } from "./accessibility.js";
import { ContextMenu } from "./context-menu.js";
import { useRowSight } from "./feed-rows.js";
import { GLYPH } from "./glyph.js";
import { useRowInset } from "./layout-margin.js";
import { FACE_KIND } from "./marks.js";
import { MenuButton } from "./menu-button.js";
import { NativeAvatar } from "./message-row.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeProblemLine } from "./native-row-marks.js";
import { NativeFoldCaret, RowWords } from "./native-row-parts.js";
import { NativeText, useTextRamp } from "./native-text.js";
import { OFFLINE_READ, useServiceReached } from "./offline-read-model.js";
import { Press, RowPress } from "./press.js";
import { useReadingSides } from "./reading-width.js";
import { useRecycledRowState } from "./recycled-row.js";
import { ReplayPrivate } from "./replay-private.js";
import { ROW_DROP_TAKES, RowDragDrop } from "./row-drag-drop.js";
import {
  ROW_LIST_ITEM,
  type RowListItem,
  type RowListParts,
  rowListItems,
} from "./row-list-items-model.js";
import { FOLD_HEARD, FOLD_HINT, ROW_HEAD_LOOK, TaskRowLookContext } from "./row-look.js";
import { heardActs, type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";
import { RowGroupedContext, RowSystemLookContext } from "./row-open.js";
import { sectionInk } from "./section-ink.js";
import {
  FOOTER_TONE,
  type ListSectionProps,
  type RowForEachProps,
  SECTION_LOOK,
  type SectionAdd,
  type SectionLook,
  type SectionOptions,
  type SectionWordsAct,
  sectionFolds,
} from "./section-look.js";
import { useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS_OFF_GRID,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const HEAD_VERTICAL = {
  [SECTION_LOOK.CAPTION]: SPACE_OFF_GRID.S2_5,
  [SECTION_LOOK.GROUP]: ROW_INSET.VERTICAL,
  [SECTION_LOOK.HOME]: 0,
} as const satisfies Record<SectionLook, number>;

const HEAD_TYPE = {
  [SECTION_LOOK.CAPTION]: { fontSize: ROLE_SIZE.TIME, fontWeight: "500" },
  [SECTION_LOOK.GROUP]: { fontSize: ROLE_SIZE.ROW_TITLE, fontWeight: "700" },
  [SECTION_LOOK.HOME]: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
} as const satisfies Record<SectionLook, TextStyle>;

const LEAD_GAP = {
  [SECTION_LOOK.CAPTION]: SPACE_OFF_GRID.S2_5,
  [SECTION_LOOK.GROUP]: SPACE_OFF_GRID.S2_5,
  [SECTION_LOOK.HOME]: ROW_HEAD_LOOK.AGENTS.gap,
} as const satisfies Record<SectionLook, number>;

const NO_FOLDS: ReadonlyMap<string, boolean> = new Map();

const NO_MENU: readonly LongPressGroup[] = [];

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  grows: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  shrinks: { flexShrink: 1 },
  centered: { alignItems: "center", justifyContent: "center" },
  end: { alignItems: "flex-end", justifyContent: "center" },
  target: { minWidth: PRESS_SIZE, minHeight: PRESS_SIZE },
  spacer: { flexGrow: 1 },
  overlaid: { marginVertical: -SPACE_OFF_GRID.S5_5 },
  sidebarEnds: { marginVertical: ROW_INSET.VERTICAL },
  headGap: { height: LAYOUT_SIZE.SECTION_PART.HEAD_GAP },
  divider: { height: StyleSheet.hairlineWidth },
  card: { overflow: "hidden" },
  foot: { gap: SPACE.S2 },
});

function HeadMark({
  owner,
  emoji,
  glyph,
  glyphColor,
  look,
  leadColumn,
}: Pick<ListSectionProps, "owner" | "emoji" | "glyph" | "glyphColor" | "leadColumn"> & {
  readonly look: SectionLook;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const ramp = useTextRamp();

  const size = useScaledSize(
    look === SECTION_LOOK.CAPTION
      ? (leadColumn?.mark ?? MARK_SIZE.INLINE_GLYPH)
      : MARK_SIZE.SECTION_GLYPH,
  );

  if (owner !== undefined) {
    return "workspace" in owner ? (
      <NativeAvatar
        name={owner.workspace.name}
        id={owner.workspace.id}
        picture={owner.workspace.picture}
        photo={owner.workspace.photo}
        kind={FACE_KIND.APP}
        size={size}
      />
    ) : (
      <NativeAvatar name={owner.person.name} picture={owner.person.picture} size={size} />
    );
  }

  if (emoji !== undefined) {
    return (
      <RawText
        accessible={false}
        dynamicTypeRamp={ramp}
        style={{ fontSize: HEAD_TYPE[look].fontSize }}
      >
        {emoji}
      </RawText>
    );
  }

  return glyph === undefined ? null : (
    <NativeGlyph
      glyph={glyph}
      size={size}
      color={glyphColor === undefined ? colors.TEXT_MUTED : sectionInk(glyphColor, dark)}
    />
  );
}

function HeadTitle({
  title,
  look,
  caret,
  ...lead
}: Pick<ListSectionProps, "owner" | "emoji" | "glyph" | "glyphColor" | "leadColumn"> & {
  readonly title: string;
  readonly look: SectionLook;
  readonly caret: ReactNode;
}) {
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);
  const { leadColumn } = lead;
  const width = useScaledSize(leadColumn?.width ?? MARK_SIZE.LEAD);
  const marked = lead.owner !== undefined || lead.emoji !== undefined || lead.glyph !== undefined;
  const carded = grouped && look === SECTION_LOOK.CAPTION;

  return (
    <View
      style={[
        styles.line,
        styles.shrinks,
        { gap: leadColumn === undefined ? GLYPH_GAP.REGULAR : LEAD_GAP[look] },
      ]}
    >
      {leadColumn !== undefined ? (
        <View style={[styles.centered, { width }]}>
          <HeadMark {...lead} look={look} />
        </View>
      ) : marked ? (
        <HeadMark {...lead} look={look} />
      ) : null}
      <View style={[styles.line, styles.shrinks, { gap: GLYPH_GAP.REGULAR }]}>
        <ReplayPrivate style={styles.shrinks}>
          <NativeText
            style={[
              HEAD_TYPE[look],
              { color: look === SECTION_LOOK.GROUP ? colors.TEXT : colors.TEXT_MUTED },
              carded ? { fontWeight: "600" } : undefined,
            ]}
          >
            {title}
          </NativeText>
        </ReplayPrivate>
        {caret}
      </View>
    </View>
  );
}

function HeadAdd({ add }: { readonly add: SectionAdd }) {
  const colors = useColors();
  const standing = useContext(RowSystemLookContext) ? styles.centered : styles.end;
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const [only, ...rest] = add.acts;

  if (only === undefined) return null;

  const glyph = <NativeGlyph glyph={GLYPH.ADD} size={size} color={colors.TEXT_MUTED} />;

  if (rest.length === 0) {
    return (
      <Press
        onPress={only.onPress}
        accessibilityRole="button"
        accessibilityLabel={only.label}
        style={[standing, styles.target]}
      >
        {glyph}
      </Press>
    );
  }

  const acts = add.acts.map((act) => ({ ...act, tone: ROW_ACTION_TONE.NEUTRAL }));

  return (
    <MenuButton label={add.label} groups={[acts]}>
      <View style={[standing, styles.target]}>{glyph}</View>
    </MenuButton>
  );
}

function HeadOptions({ options }: { readonly options: SectionOptions }) {
  const colors = useColors();
  const standing = useContext(RowSystemLookContext) ? styles.centered : styles.end;
  const size = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <MenuButton label={options.label} groups={options.groups}>
      <View style={[standing, styles.target]}>
        <NativeGlyph glyph={options.symbol} size={size} color={colors.TEXT_MUTED} />
      </View>
    </MenuButton>
  );
}

function HeadWords({ act }: { readonly act: SectionWordsAct }) {
  const colors = useColors();
  const grouped = useContext(RowGroupedContext);

  return (
    <Press
      onPress={act.onPress}
      accessibilityRole="button"
      accessibilityLabel={act.heard}
      style={[styles.end, styles.target]}
    >
      <RowWords
        size={ROLE_SIZE.TIME}
        weight={grouped ? "600" : "500"}
        ink={grouped ? colors.ACCENT_TEXT : colors.TEXT}
      >
        {act.label}
      </RowWords>
    </Press>
  );
}

function HeadPress({
  heard,
  value,
  folded,
  onFold,
  menu,
  children,
}: {
  readonly heard: string;
  readonly value: string | undefined;
  readonly folded: boolean;
  readonly onFold: (() => void) | undefined;
  readonly menu: readonly LongPressGroup[];
  readonly children: ReactNode;
}) {
  const acts = heardActs(menu);

  const spoken =
    onFold === undefined
      ? { accessibilityValue: value === undefined ? undefined : { text: value } }
      : {
          accessibilityValue: { text: folded ? FOLD_HEARD.SHUT : FOLD_HEARD.OPEN },
          accessibilityHint: FOLD_HINT,
        };

  const pressed = (
    <RowPress onPress={onFold}>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={heard}
        {...spoken}
        accessibilityActions={acts.map(({ name }) => ({ name, label: name }))}
        onAccessibilityAction={({ nativeEvent }) =>
          acts.find(({ name }) => name === nativeEvent.actionName)?.onPress()
        }
        onAccessibilityTap={onFold}
      >
        {children}
      </View>
    </RowPress>
  );

  return acts.length === 0 ? pressed : <ContextMenu groups={menu}>{pressed}</ContextMenu>;
}

function SectionHead({
  section,
  parted,
  folded,
  onFold,
}: {
  readonly section: ListSectionProps;
  readonly parted: boolean;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
}) {
  const colors = useColors();
  const inset = useRowInset();
  const stacked = useAccessibilitySize();
  const grouped = useContext(RowGroupedContext);
  const system = useContext(RowSystemLookContext);
  const { title = "", look = SECTION_LOOK.CAPTION, menu = NO_MENU } = section;
  const foldable = sectionFolds(section, system);
  const { progress, leadColumn, onDropLink, add, options } = section;
  const home = look === SECTION_LOOK.HOME;
  const words = section.more ?? section.act;
  const count = section.count === 0 ? undefined : section.count;
  const lead = useScaledSize(leadColumn?.width ?? 0);

  const start = grouped
    ? inset.margin + SPACE.S5
    : system
      ? LAYOUT_SIZE.SIDEBAR.INSET
      : leadColumn !== undefined
        ? inset.margin + leadColumn.gutter
        : home
          ? inset.margin
          : inset.lead;

  const figures =
    home || (progress === undefined && count === undefined) ? null : (
      <RowWords size={HEAD_TYPE[look].fontSize} ink={colors.TEXT_MUTED} lines={1} figures>
        {progress === undefined ? String(count) : `${progress.done}/${progress.total}`}
      </RowWords>
    );

  const caret = foldable ? <NativeFoldCaret folded={folded} /> : null;
  const ending = home ? null : caret;

  const trailing = (
    <>
      {figures}
      <View style={styles.spacer} />
      {ending}
    </>
  );

  const loneAdd = words === undefined && options === undefined;

  const ends =
    words === undefined && options === undefined && add === undefined ? null : (
      <View
        style={[
          styles.line,
          system ? styles.sidebarEnds : loneAdd && !stacked ? styles.overlaid : undefined,
        ]}
      >
        {words === undefined ? null : <HeadWords act={words} />}
        {options === undefined ? null : <HeadOptions options={options} />}
        {add === undefined ? null : <HeadAdd add={add} />}
      </View>
    );

  const counted = progress?.heard ?? (count === undefined ? undefined : String(count));

  const pressed = (
    <HeadPress
      heard={counted === undefined || home ? title : `${title}, ${counted}`}
      value={home ? counted : undefined}
      folded={folded}
      onFold={foldable ? () => onFold(!folded) : undefined}
      menu={menu}
    >
      <View
        style={[
          stacked ? { gap: SPACE.S1 } : styles.line,
          { paddingVertical: HEAD_VERTICAL[look] },
          stacked ? undefined : { gap: GLYPH_GAP.REGULAR },
          home
            ? {
                minHeight: system ? LAYOUT_SIZE.SIDEBAR.HEAD : LAYOUT_SIZE.SECTION_PART.HEAD_HEIGHT,
              }
            : undefined,
          stacked && home ? { justifyContent: "center" } : undefined,
        ]}
      >
        <HeadTitle {...section} title={title} look={look} caret={home ? caret : null} />
        {!stacked ? (
          trailing
        ) : figures === null && ending === null ? null : (
          <View
            style={[
              styles.line,
              {
                gap: GLYPH_GAP.REGULAR,
                paddingLeft: leadColumn === undefined ? 0 : lead + LEAD_GAP[look],
              },
            ]}
          >
            {trailing}
          </View>
        )}
      </View>
    </HeadPress>
  );

  const sides = useReadingSides();
  const divided = parted && look === SECTION_LOOK.GROUP;

  const above = grouped
    ? SPACE_OFF_GRID.S1_5
    : system
      ? LAYOUT_SIZE.SIDEBAR.SECTION_GAP
      : divided
        ? SPACE_OFF_GRID.S5_5
        : parted && home
          ? SPACE.S4
          : 0;

  const drawn = (
    <View
      style={[
        stacked ? undefined : styles.line,
        {
          paddingLeft: start,
          paddingRight: grouped ? start : system ? LAYOUT_SIZE.SIDEBAR.HEAD_END : inset.margin,
        },
      ]}
    >
      <View style={stacked ? undefined : styles.grows}>{pressed}</View>
      {ends}
    </View>
  );

  return (
    <View style={{ paddingTop: above }}>
      {divided ? (
        <View
          style={[styles.divider, { marginHorizontal: -sides, backgroundColor: colors.CHIP_EDGE }]}
        />
      ) : null}
      <RowDragDrop
        takes={ROW_DROP_TAKES.LINK}
        onDrop={
          onDropLink === undefined ? undefined : ({ texts: [link] }) => link && onDropLink(link)
        }
      >
        {(targeted) => (
          <View style={{ backgroundColor: targeted ? colors.SELECTED : undefined }}>{drawn}</View>
        )}
      </RowDragDrop>
    </View>
  );
}

function FootWords({ section }: { readonly section: ListSectionProps }) {
  const colors = useColors();
  const reached = useServiceReached();
  const { footer = "", footerTone: tone = FOOTER_TONE.NOTE, footerLink, footerAct } = section;
  const unread = tone === FOOTER_TONE.READ_FAILED;
  const failure = tone === FOOTER_TONE.FAILURE || (unread && reached);
  const danger = tone === FOOTER_TONE.DANGER;
  useAnnounced(failure || danger ? footer : undefined, true);

  if (failure) return <NativeProblemLine text={footer} />;

  if (unread) {
    return (
      <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED}>
        {OFFLINE_READ.title}
      </RowWords>
    );
  }

  const act =
    footerLink === undefined
      ? footerAct
      : {
          label: footerLink.label,
          heard: footerLink.label,
          onPress: () => void Linking.openURL(footerLink.address),
        };

  return (
    <View style={[styles.line, styles.foot]}>
      <RowWords size={ROLE_SIZE.TIME} ink={danger ? colors.DANGER : colors.TEXT_MUTED}>
        {footer}
      </RowWords>
      {act === undefined ? null : (
        <Press onPress={act.onPress} accessibilityRole="button" accessibilityLabel={act.heard}>
          <RowWords size={ROLE_SIZE.TIME} weight="600" ink={colors.ACCENT_TEXT}>
            {act.label}
          </RowWords>
        </Press>
      )}
    </View>
  );
}

function SectionFoot({ section }: { readonly section: ListSectionProps }) {
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);

  return (
    <View
      style={{
        paddingLeft: grouped ? inset.margin + SPACE.S5 : inset.lead,
        paddingRight: inset.margin,
        paddingVertical: SPACE.S2,
      }}
    >
      <FootWords section={section} />
    </View>
  );
}

function UnheadedGap() {
  const colors = useColors();

  return (
    <View style={{ paddingTop: LAYOUT_SIZE.SECTION_PART.UNHEADED_GAP }}>
      <View style={[styles.divider, { backgroundColor: colors.CHIP_EDGE }]} />
    </View>
  );
}

function RunEnd({
  onAtEnd,
  children,
}: {
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly children: ReactNode;
}) {
  const [shown, show] = useRecycledRowState(false);
  useRowSight((sight) => show(sight.shown));

  useEffect(() => {
    if (!shown) return undefined;

    return () => onAtEnd(false);
  }, [shown, onAtEnd]);

  useEffect(() => {
    if (shown) onAtEnd(true);
  });

  return children;
}

type SectionItem = RowListItem<ListSectionProps>;

function SectionRow({ item, leads }: { readonly item: SectionItem; readonly leads: boolean }) {
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const system = useContext(RowSystemLookContext);
  const { section, first, last, parted, onAtEnd } = item;
  const drawn = item.draw();
  const row = onAtEnd === undefined ? drawn : <RunEnd onAtEnd={onAtEnd}>{drawn}</RunEnd>;

  if (section === undefined) return row;

  const unheaded = first && section.props.title === undefined;

  if (system) {
    return (
      <View style={{ paddingTop: unheaded && !leads ? LAYOUT_SIZE.SIDEBAR.SECTION_GAP : 0 }}>
        {row}
      </View>
    );
  }

  if (!grouped) {
    return (
      <>
        {unheaded && parted && section.props.look === SECTION_LOOK.GROUP ? <UnheadedGap /> : null}
        {row}
      </>
    );
  }

  const top = first ? RADIUS_OFF_GRID.CARD : 0;
  const bottom = last ? RADIUS_OFF_GRID.CARD : 0;

  return (
    <View
      style={[
        styles.card,
        {
          marginTop: !unheaded ? 0 : leads ? LAYOUT_SIZE.SECTION_PART.FIRST_CARD_GAP : SPACE.S3,
          marginHorizontal: inset.margin,
          borderTopLeftRadius: top,
          borderTopRightRadius: top,
          borderBottomLeftRadius: bottom,
          borderBottomRightRadius: bottom,
        },
      ]}
    >
      <View style={{ marginBottom: last ? -CARD_SIZE.EDGE : 0 }}>{row}</View>
    </View>
  );
}

const SectionPartedContext = createContext(false);

export function SectionItemView({
  item,
  leads = false,
  onFold,
}: {
  readonly item: SectionItem;
  readonly leads?: boolean | undefined;
  readonly onFold: (key: string, folded: boolean) => void;
}) {
  const around = useContext(TaskRowLookContext);
  const { section } = item;

  const drawn =
    item.kind === ROW_LIST_ITEM.ROW || section === undefined ? (
      <SectionRow item={item} leads={leads} />
    ) : item.kind === ROW_LIST_ITEM.GAP ? (
      <View style={styles.headGap} />
    ) : item.kind === ROW_LIST_ITEM.HEAD ? (
      <SectionHead
        section={section.props}
        parted={item.parted}
        folded={item.folded}
        onFold={(folded) => {
          onFold(section.key, folded);
          section.props.onFold?.(folded);
        }}
      />
    ) : (
      <SectionFoot section={section.props} />
    );

  return (
    <TaskRowLookContext value={item.home ? ROW_HEAD_LOOK.AGENTS : around}>
      <SectionPartedContext value={item.parted}>{drawn}</SectionPartedContext>
    </TaskRowLookContext>
  );
}

export function useSectionItems(
  children: ReactNode,
  { plain, sidebar }: { readonly plain: boolean; readonly sidebar: boolean },
) {
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(NO_FOLDS);

  const items = useMemo(
    () =>
      rowListItems<ListSectionProps>(
        children,
        PARTS,
        (key, props) => sectionFolds(props, sidebar) && (props.folded ?? folds.get(key) ?? false),
        ({ look }) => plain && look !== SECTION_LOOK.HOME,
      ),
    [children, folds, plain, sidebar],
  );

  const onFold = useCallback(
    (key: string, folded: boolean) => setFolds((was) => new Map(was).set(key, folded)),
    [],
  );

  return { items, onFold };
}

export function FabricListSection(props: ListSectionProps) {
  const parted = useContext(SectionPartedContext);
  const grouped = useContext(RowGroupedContext);
  const system = useContext(RowSystemLookContext);

  const { items, onFold } = useSectionItems(<FabricListSection {...props} />, {
    plain: !grouped && !system,
    sidebar: system,
  });

  return items.map((item) => (
    <SectionItemView key={item.key} item={{ ...item, parted }} onFold={onFold} />
  ));
}

export function FabricRowForEach<Item>({ data, keyOf, children, onAtEnd }: RowForEachProps<Item>) {
  const rows = data.map((item) => <Fragment key={keyOf(item)}>{children(item)}</Fragment>);

  return onAtEnd === undefined ? rows : <RunEnd onAtEnd={onAtEnd}>{rows}</RunEnd>;
}

export function FabricPartedSections({ children }: { readonly children: ReactNode }) {
  return Children.toArray(children).map((section, index) => (
    <SectionPartedContext
      key={isValidElement(section) && section.key !== null ? section.key : index}
      value={index > 0}
    >
      {section}
    </SectionPartedContext>
  ));
}

export function FabricHomeSections({ children }: { readonly children: ReactNode }) {
  return (
    <TaskRowLookContext value={ROW_HEAD_LOOK.AGENTS}>
      <FabricPartedSections>{children}</FabricPartedSections>
    </TaskRowLookContext>
  );
}

const PARTS: RowListParts<ListSectionProps> = {
  section: FabricListSection,
  run: FabricRowForEach,
  parted: FabricPartedSections,
  home: FabricHomeSections,
};
