import type { DraftCopy } from "@repo/features/draft-text";
import { markdownPlainText } from "@repo/features/markdown-plain-text";
import { dayAndTimeText } from "@repo/features/time-format";
import { SymbolView } from "expo-symbols";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useBoldText, useScaledSize } from "./accessibility.js";
import type { TitleMark } from "./bar-title-model.js";
import { useOverChatBackground } from "./chat-background.js";
import { ContextMenu } from "./context-menu.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { heldMenuFrame } from "./held-menu-model.js";
import {
  KEEP_ACT,
  KEEP_SYMBOL,
  KEEP_WORDS,
  type KeepAct,
  type Kept,
  keepActs,
} from "./keep-model.js";
import { LongPressMenu } from "./long-press-menu.js";
import { MARKDOWN_LOOK, type MarkdownLook, proseType } from "./markdown-model.js";
import { MenuButton } from "./menu-button.js";
import { MessageBar } from "./message-bar.js";
import { COPY_MESSAGE } from "./message-bar-model.js";
import { NativeText as Text } from "./native-text.js";
import type { PictureRef } from "./picture-ref-model.js";
import { OwnPresses, Press } from "./press.js";
import { useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import {
  filledGroups,
  type LongPressGroup,
  ROW_ACTION_TONE,
  type RowAction,
} from "./row-menu-model.js";
import { NativeSelectableWords } from "./selectable-words-native.js";
import {
  type CommentedMedia,
  commentedMedia,
  type ListedPicture,
  NO_PLACE,
  originWords,
  type PictureOrigin,
  type PicturePlace,
  type ThreadMediaRow,
  threadPictures,
  VIEWED_KIND,
  type ViewedKind,
  type ViewedPicture,
} from "./thread-media-model.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE } from "./tokens/space.js";
import { LINE_HEIGHT_SCALE, TEXT_FONT } from "./tokens/type.js";
import { type UndeliveredLine, undeliveredMenu } from "./undelivered-menu-model.js";

export { type PictureOrigin, VIEWED_KIND, type ViewedPicture } from "./thread-media-model.js";

const REGULAR_WEIGHT = 400;
const BOLD_TEXT_WEIGHT = 500;

const styles = StyleSheet.create({
  host: { alignSelf: "stretch" },
  hugs: { alignSelf: "flex-start" },
  unseen: { opacity: 0 },
  acts: { flexDirection: "row" },
  act: { width: PRESS_SIZE, height: PRESS_SIZE, alignItems: "center", justifyContent: "center" },
});

export interface HeldAct {
  readonly label: string;
  readonly symbol: Glyph;
  readonly destructive?: boolean | undefined;
  readonly onPress: () => void;
}

export interface Keeping {
  readonly open: (kept: Kept) => void;
  readonly view: (pictures: readonly ViewedPicture[], index: number) => void;
  readonly keep: (kept: Kept, act: KeepAct) => void;
  readonly copyWords: (words: string, onCopied?: () => void) => void;
  readonly shareWords: (words: string) => void;
  readonly copyRich: (copy: DraftCopy, onCopied?: () => void) => void;
}

const KeepingDoor = createContext<Keeping | undefined>(undefined);

const CopyWordsDoor = createContext<Keeping["copyWords"] | undefined>(undefined);

const OriginDoor = createContext<PictureOrigin | undefined>(undefined);

interface MeasuredThumbnail {
  readonly measureInWindow: (
    done: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

export interface ThumbnailRef {
  readonly current: MeasuredThumbnail | null;
}

interface SetMember {
  readonly row: string | undefined;
  readonly picture: ListedPicture;
  readonly drawn: ThumbnailRef;
}

interface PictureSetHeld {
  readonly members: Set<SetMember>;
  readonly rows?: RefObject<() => readonly ThreadMediaRow[]> | undefined;
}

const SetDoor = createContext<PictureSetHeld | undefined>(undefined);

const SelectingDoor = createContext<
  { readonly words: string; readonly done: () => void } | undefined
>(undefined);

export function KeepingProvider({
  keeping,
  children,
}: {
  readonly keeping: Keeping;
  readonly children: ReactNode;
}) {
  return (
    <KeepingDoor value={keeping}>
      <CopyWordsProvider copyWords={keeping.copyWords}>{children}</CopyWordsProvider>
    </KeepingDoor>
  );
}

export function CopyWordsProvider({
  copyWords,
  children,
}: {
  readonly copyWords: Keeping["copyWords"];
  readonly children: ReactNode;
}) {
  return <CopyWordsDoor value={copyWords}>{children}</CopyWordsDoor>;
}

const LeadDoor = createContext<readonly HeldAct[]>([]);

const LeadGroupsDoor = createContext<readonly LongPressGroup[]>([]);

export function HeldLeadProvider({
  acts,
  groups = [],
  children,
}: {
  readonly acts: readonly HeldAct[];
  readonly groups?: readonly LongPressGroup[] | undefined;
  readonly children: ReactNode;
}) {
  return (
    <LeadDoor value={acts}>
      <LeadGroupsDoor value={groups}>{children}</LeadGroupsDoor>
    </LeadDoor>
  );
}

export function PictureOriginProvider({
  origin,
  children,
}: {
  readonly origin: PictureOrigin;
  readonly children: ReactNode;
}) {
  return <OriginDoor value={origin}>{children}</OriginDoor>;
}

export function usePictureOrigin(): PictureOrigin | undefined {
  return useContext(OriginDoor);
}

function OwnPictureSet({ children }: { readonly children: ReactNode }) {
  const [set] = useState((): PictureSetHeld => ({ members: new Set() }));

  return <SetDoor value={set}>{children}</SetDoor>;
}

export function ThreadPicturesProvider({
  rows,
  children,
}: {
  readonly rows: () => readonly ThreadMediaRow[];
  readonly children: ReactNode;
}) {
  const rowsNow = useRef(rows);

  useLayoutEffect(() => {
    rowsNow.current = rows;
  }, [rows]);

  const [set] = useState((): PictureSetHeld => ({ members: new Set(), rows: rowsNow }));

  return <SetDoor value={set}>{children}</SetDoor>;
}

export function PictureSetProvider({
  apart = false,
  children,
}: {
  readonly apart?: boolean | undefined;
  readonly children: ReactNode;
}) {
  const outer = useContext(SetDoor);

  const own = outer === undefined || (apart && outer.rows === undefined);

  return own ? <OwnPictureSet>{children}</OwnPictureSet> : children;
}

function placeOf(drawn: ThumbnailRef): Promise<PicturePlace | undefined> {
  return new Promise((done) => {
    const thumbnail = drawn.current;

    if (thumbnail === null) {
      done(undefined);

      return;
    }

    thumbnail.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
  });
}

async function viewAmong(
  keeping: Keeping,
  members: readonly SetMember[],
  rows: readonly ThreadMediaRow[] | undefined,
  pressed: SetMember,
  startSeconds: number | undefined,
): Promise<void> {
  const measured = await Promise.all(
    members.map(async (member) => ({ ...member, place: await placeOf(member.drawn) })),
  );

  const placed = measured.flatMap((each) =>
    each.place === undefined && each.drawn !== pressed.drawn
      ? []
      : [{ ...each, place: each.place ?? NO_PLACE }],
  );

  const shown = placed.find(({ drawn }) => drawn === pressed.drawn);

  if (shown === undefined) return;
  const { pictures, index } = threadPictures(rows, placed, shown, startSeconds);
  keeping.view(pictures, index);
}

export interface ViewedSource {
  readonly kind: ViewedKind;
  readonly source: string;
  readonly headers: Readonly<Record<string, string>> | undefined;
}

export function usePictureView(
  source: string | null | undefined,
  name: string,
  drawn: ThumbnailRef,
  caption?: string | undefined,
  ref?: PictureRef | null | undefined,
): (() => void) | undefined {
  const viewed = useMemo(
    () => (source == null ? undefined : { kind: VIEWED_KIND.PICTURE, source, headers: undefined }),
    [source],
  );

  const view = useMediaView(viewed, name, drawn, caption, ref);

  return view === undefined ? undefined : () => view();
}

export function useMediaView(
  viewed: ViewedSource | undefined,
  name: string,
  drawn: ThumbnailRef,
  caption?: string | undefined,
  ref?: PictureRef | null | undefined,
): ((startSeconds?: number) => void) | undefined {
  const keeping = useContext(KeepingDoor);
  const origin = useContext(OriginDoor);
  const set = useContext(SetDoor);
  const row = useRecycledRow();
  const { title, subtitle } = originWords(origin, name);
  const rawMark = origin?.mark;
  const markAsset = rawMark?.asset;
  const markInkLight = rawMark?.ink?.light;
  const markInkDark = rawMark?.ink?.dark;
  const markEmoji = rawMark?.emoji;
  const { id: mediaId, name: mediaName } = commentedMedia(ref, name) ?? {};

  const media = useMemo<CommentedMedia | undefined>(
    () =>
      mediaId === undefined || mediaName === undefined
        ? undefined
        : { id: mediaId, name: mediaName },
    [mediaId, mediaName],
  );

  const mark = useMemo<TitleMark | undefined>(() => {
    if (markAsset === undefined) return undefined;

    return {
      asset: markAsset,
      ink:
        markInkLight !== undefined && markInkDark !== undefined
          ? { light: markInkLight, dark: markInkDark }
          : undefined,
      emoji: markEmoji,
    };
  }, [markAsset, markInkLight, markInkDark, markEmoji]);

  useEffect(() => {
    if (set === undefined || viewed === undefined) return;

    const standing: SetMember = {
      row,
      picture: { ...viewed, title, subtitle, caption, mark, media },
      drawn,
    };

    set.members.add(standing);

    return () => {
      set.members.delete(standing);
    };
  }, [set, row, viewed, title, subtitle, caption, mark, media, drawn]);

  if (keeping === undefined || viewed === undefined) return undefined;

  return (startSeconds) => {
    const members = set === undefined ? [] : [...set.members];
    const pressed = members.find((each) => each.drawn === drawn);

    if (pressed === undefined) {
      const alone = {
        row,
        picture: { ...viewed, title, subtitle, caption, mark, media },
        drawn,
      };

      void viewAmong(keeping, [alone], undefined, alone, startSeconds);

      return;
    }

    void viewAmong(keeping, members, set?.rows?.current(), pressed, startSeconds);
  };
}

export function usePicturesView():
  | ((
      pictures: readonly (Omit<ViewedPicture, "place" | "kind" | "headers"> & {
        readonly kind?: ViewedKind | undefined;
      })[],
      index: number,
    ) => void)
  | undefined {
  const keeping = useContext(KeepingDoor);
  const origin = useContext(OriginDoor);

  if (keeping === undefined) return undefined;

  return (pictures, index) =>
    keeping.view(
      pictures.map((picture) => ({
        ...picture,
        kind: picture.kind ?? VIEWED_KIND.PICTURE,
        headers: undefined,
        mark: picture.mark ?? origin?.mark,
        place: NO_PLACE,
      })),
      index,
    );
}

export function useCopyWords(): Keeping["copyWords"] | undefined {
  return useContext(CopyWordsDoor);
}

export function useLeadActs(): readonly HeldAct[] {
  return useContext(LeadDoor);
}

export function useKeptActs(kept: Kept | undefined): readonly HeldAct[] {
  const keeping = useContext(KeepingDoor);
  const lead = useContext(LeadDoor);

  if (kept === undefined) return lead;

  const own =
    keeping === undefined
      ? []
      : keepActs(kept).map((act) => ({
          label: KEEP_WORDS[act],
          symbol: KEEP_SYMBOL[act],
          onPress: () => keeping.keep(kept, act),
        }));

  return [...lead, ...own];
}

export function useQuickLook(kept: Kept | undefined): (() => void) | undefined {
  const keeping = useContext(KeepingDoor);

  if (keeping === undefined || kept === undefined) return undefined;

  return () => keeping.open(kept);
}

export function useKeptOpen(): ((kept: Kept) => void) | undefined {
  const keeping = useContext(KeepingDoor);

  if (keeping === undefined) return undefined;

  return (kept) => keeping.open(kept);
}

const MESSAGE_ACT_WORDS = {
  COPY_LINK: "Copy link",
  SELECT_TEXT: "Select text",
  SHARE: KEEP_WORDS[KEEP_ACT.SHARE],
  MORE: "More",
} as const;

function useMessageActs(
  words: string,
  link: string | undefined,
  more: readonly HeldAct[],
  selectText: (() => void) | undefined,
): readonly HeldAct[] {
  const keeping = useContext(KeepingDoor);
  const copyWords = useCopyWords();

  if (copyWords === undefined || words.trim() === "") return more;

  return [
    { label: COPY_MESSAGE, symbol: GLYPH.COPY, onPress: () => copyWords(words) },
    ...(link === undefined
      ? []
      : [
          {
            label: MESSAGE_ACT_WORDS.COPY_LINK,
            symbol: GLYPH.LINK,
            onPress: () => copyWords(link),
          },
        ]),
    ...more,
    ...(selectText === undefined
      ? []
      : [
          {
            label: MESSAGE_ACT_WORDS.SELECT_TEXT,
            symbol: GLYPH.SELECT_TEXT,
            onPress: selectText,
          },
        ]),
    ...(keeping === undefined
      ? []
      : [
          {
            label: MESSAGE_ACT_WORDS.SHARE,
            symbol: GLYPH.SHARE,
            onPress: () => keeping.shareWords(words),
          },
        ]),
  ];
}

const NO_ACTS: readonly HeldAct[] = [];

const MessageActsDoor = createContext<readonly HeldAct[]>(NO_ACTS);

export function useMessageActsHere(): readonly HeldAct[] {
  return useContext(MessageActsDoor);
}

interface MessageMenuContent {
  readonly acts: readonly HeldAct[];
  readonly groups: readonly LongPressGroup[];
  readonly title: string | undefined;
}

function messageMenuContent(
  acts: readonly HeldAct[],
  groups: readonly LongPressGroup[],
  at: number | undefined,
  undelivered: UndeliveredLine | undefined,
): MessageMenuContent {
  const title = at === undefined ? undefined : dayAndTimeText(at);

  if (undelivered === undefined) return { acts, groups, title };

  return {
    acts: NO_ACTS,
    groups: [...undeliveredMenu(undelivered, acts).map((group) => group.map(heldItem)), ...groups],
    title: undelivered.why === "" ? title : undelivered.why,
  };
}

function barGroups(
  { acts, groups }: Pick<MessageMenuContent, "acts" | "groups">,
  selecting: boolean,
): readonly LongPressGroup[] {
  return selecting ? [] : [acts.map(heldItem), ...groups];
}

export interface PieceSelection {
  readonly on: boolean;
  readonly set: (on: boolean) => void;
}

export function MessageMenu({
  words,
  at,
  link,
  more = [],
  groups = [],
  width,
  hugs,
  ownCorner,
  undelivered,
  piece,
  foot,
  children,
}: {
  readonly words: string;
  readonly at: number | undefined;
  readonly link?: string | undefined;
  readonly more?: readonly HeldAct[] | undefined;
  readonly groups?: readonly LongPressGroup[] | undefined;
  readonly width?: number | undefined;
  readonly hugs?: number | undefined;
  readonly ownCorner?: number | undefined;
  readonly undelivered?: UndeliveredLine | undefined;
  readonly piece?: PieceSelection | undefined;
  readonly foot?: ReactNode | undefined;
  readonly children: ReactElement;
}) {
  const [ownSelecting, setOwnSelecting] = useRecycledRowState(false);
  const { on: selecting, set: setSelecting } = piece ?? { on: ownSelecting, set: setOwnSelecting };
  const acts = useMessageActs(words, link, more, () => setSelecting(true));
  const ground = useMessageGround();
  const content = messageMenuContent(acts, groups, at, undelivered);

  const held = selecting ? (
    <Selecting words={words} onDone={() => setSelecting(false)}>
      {children}
    </Selecting>
  ) : (
    <HeldMenu {...content} width={width} hugs={hugs} ownCorner={ownCorner} ground={ground}>
      {children}
    </HeldMenu>
  );

  return (
    <MessageActsDoor value={acts}>
      {piece === undefined ? (
        <MessageBar groups={barGroups(content, selecting)} title={content.title}>
          {held}
        </MessageBar>
      ) : (
        held
      )}
      {foot}
    </MessageActsDoor>
  );
}

export function MessageRowBar({
  words,
  at,
  link,
  more,
  groups,
  undelivered,
  selecting,
  onSelectText,
  children,
}: {
  readonly words: string;
  readonly at: number | undefined;
  readonly link: string | undefined;
  readonly more: readonly HeldAct[];
  readonly groups: readonly LongPressGroup[];
  readonly undelivered: UndeliveredLine | undefined;
  readonly selecting: boolean;
  readonly onSelectText: (() => void) | undefined;
  readonly children: ReactElement;
}) {
  const acts = useMessageActs(words, link, more, onSelectText);
  const content = messageMenuContent(acts, groups, at, undelivered);

  return (
    <MessageBar groups={barGroups(content, selecting)} title={content.title}>
      {children}
    </MessageBar>
  );
}

export function TurnActs({
  words,
  link,
  more = [],
}: {
  readonly words: string;
  readonly link?: string | undefined;
  readonly more?: readonly HeldAct[] | undefined;
}) {
  const colors = useColors();
  const keeping = useContext(KeepingDoor);
  const size = useScaledSize(MARK_SIZE.GLYPH);

  const copyable = words.trim() !== "";

  if (keeping === undefined || (!copyable && more.length === 0)) return null;

  const acts: readonly HeldAct[] = [
    ...(copyable
      ? [{ label: COPY_MESSAGE, symbol: GLYPH.COPY, onPress: () => keeping.copyWords(words) }]
      : []),
    ...(link === undefined
      ? []
      : [
          {
            label: MESSAGE_ACT_WORDS.COPY_LINK,
            symbol: GLYPH.LINK,
            onPress: () => keeping.copyWords(link),
          },
        ]),
    ...(copyable
      ? [
          {
            label: MESSAGE_ACT_WORDS.SHARE,
            symbol: GLYPH.SHARE,
            onPress: () => keeping.shareWords(words),
          },
        ]
      : []),
  ];

  return (
    <View style={styles.acts}>
      {acts.map((act) => (
        <Press
          key={act.label}
          onPress={act.onPress}
          accessibilityRole="button"
          accessibilityLabel={act.label}
          style={styles.act}
        >
          <SymbolView
            name={glyphSymbol(act.symbol)}
            size={glyphBox(act.symbol, size)}
            tintColor={colors.TEXT_MUTED}
          />
        </Press>
      ))}
      {more.length === 0 ? null : (
        <MenuButton label={MESSAGE_ACT_WORDS.MORE} groups={[more.map(heldItem)]}>
          <View style={styles.act}>
            <SymbolView
              name={glyphSymbol(GLYPH.MORE)}
              size={glyphBox(GLYPH.MORE, size)}
              tintColor={colors.TEXT_MUTED}
            />
          </View>
        </MenuButton>
      )}
    </View>
  );
}

export function useKeeping(): Keeping | undefined {
  return useContext(KeepingDoor);
}

const WashDoor = createContext<readonly string[]>([]);

export function MessageWashProvider({
  color,
  children,
}: {
  readonly color: string | undefined;
  readonly children: ReactNode;
}) {
  const under = useContext(WashDoor);

  return <WashDoor value={color === undefined ? under : [...under, color]}>{children}</WashDoor>;
}

export function useMessageGround(): readonly string[] {
  const ground = useColors().GROUND;
  const washes = useContext(WashDoor);
  const over = useOverChatBackground();
  const painted = [ground, ...washes];

  return over ? painted.map(() => "transparent") : painted;
}

export function heldItem(act: HeldAct): RowAction {
  return {
    label: act.label,
    symbol: act.symbol,
    tone: act.destructive === true ? ROW_ACTION_TONE.DESTRUCTIVE : ROW_ACTION_TONE.NEUTRAL,
    onPress: act.onPress,
  };
}

export function HeldSwiftMenu({
  acts,
  title,
  groups = [],
  ground,
  children,
}: {
  readonly acts: readonly HeldAct[];
  readonly title?: string | undefined;
  readonly groups?: readonly LongPressGroup[] | undefined;
  readonly ground?: readonly string[] | undefined;
  readonly children: ReactElement;
}) {
  return (
    <LongPressMenu groups={[acts.map(heldItem), ...groups]} title={title} ground={ground}>
      {children}
    </LongPressMenu>
  );
}

export function HeldMenu({
  acts,
  groups: own = [],
  title,
  ground,
  reaches = true,
  hugs,
  ownCorner,
  children,
}: {
  readonly acts: readonly HeldAct[];
  readonly groups?: readonly LongPressGroup[] | undefined;
  readonly title?: string | undefined;
  readonly width?: number | undefined;
  readonly hugs?: number | undefined;
  readonly ownCorner?: number | undefined;
  readonly ground?: readonly string[] | undefined;
  readonly reaches?: boolean | undefined;
  readonly children: ReactElement;
}) {
  const groups = [...own, ...useContext(LeadGroupsDoor)];
  const { GROUND } = useColors();
  const over = useOverChatBackground();
  const allGroups: readonly LongPressGroup[] = [acts.map(heldItem), ...groups];

  if (filledGroups(allGroups).length === 0)
    return <ContextMenu groups={[]}>{children}</ContextMenu>;

  if (ownCorner !== undefined)
    return (
      <ContextMenu groups={allGroups} title={title} corner={ownCorner}>
        {children}
      </ContextMenu>
    );

  const { across, down, corner } = heldMenuFrame(ground, reaches);

  const content =
    ground === undefined ? (
      children
    ) : (
      <View
        style={{
          paddingHorizontal: across,
          paddingVertical: down,
          borderRadius: corner,
          backgroundColor: ground[0],
        }}
      >
        {ground.slice(1).map((color, index) => (
          <View
            key={index}
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { borderRadius: corner, backgroundColor: color }]}
          />
        ))}
        {children}
      </View>
    );

  return (
    <View
      style={[
        hugs === undefined ? styles.host : [styles.hugs, { maxWidth: hugs + across * 2 }],
        { marginHorizontal: -across, marginVertical: -down },
      ]}
    >
      <ContextMenu
        groups={allGroups}
        title={title}
        corner={corner}
        liftGround={over && ground !== undefined ? GROUND : undefined}
        style={styles.host}
      >
        {content}
      </ContextMenu>
    </View>
  );
}

export function CardMenu({
  words,
  link,
  width,
  surface,
  undelivered,
  children,
}: {
  readonly words: string;
  readonly link?: string | undefined;
  readonly width?: number | undefined;
  readonly surface: string;
  readonly undelivered?: UndeliveredLine | undefined;
  readonly children: ReactElement;
}) {
  const acts = useMessageActs(words, link, [], undefined);

  return (
    <HeldMenu
      {...messageMenuContent(acts, [], undefined, undelivered)}
      width={width}
      ground={[surface]}
      reaches={false}
    >
      {children}
    </HeldMenu>
  );
}

export function CardMessageActs({
  words,
  link,
  children,
}: {
  readonly words: string;
  readonly link?: string | undefined;
  readonly children: ReactNode;
}) {
  const acts = useMessageActs(words, link, [], undefined);

  return <MessageActsDoor value={acts}>{children}</MessageActsDoor>;
}

export function CopyWordsMenu({
  words,
  width,
  hugs,
  children,
}: {
  readonly words: string;
  readonly width?: number | undefined;
  readonly hugs?: number | undefined;
  readonly children: ReactElement;
}) {
  const [selecting, setSelecting] = useRecycledRowState(false);
  const acts = useMessageActs(words, undefined, [], () => setSelecting(true));
  const ground = useMessageGround();

  return (
    <MessageBar groups={barGroups({ acts, groups: [] }, selecting)}>
      {selecting ? (
        <Selecting words={words} onDone={() => setSelecting(false)}>
          {children}
        </Selecting>
      ) : (
        <HeldMenu acts={acts} width={width} hugs={hugs} ground={ground}>
          {children}
        </HeldMenu>
      )}
    </MessageBar>
  );
}

function Selecting({
  words,
  onDone,
  children,
}: {
  readonly words: string;
  readonly onDone: () => void;
  readonly children: ReactElement;
}) {
  return <SelectingDoor value={{ words, done: onDone }}>{children}</SelectingDoor>;
}

export function MessageWords({
  inset,
  look = MARKDOWN_LOOK.MESSAGE,
  children,
}: {
  readonly inset?: number | undefined;
  readonly look?: MarkdownLook | undefined;
  readonly children: ReactElement;
}) {
  const selecting = useContext(SelectingDoor);

  if (selecting === undefined) return children;

  return (
    <OwnPresses style={inset === undefined ? undefined : { padding: inset }}>
      <SelectedWords words={selecting.words} look={look} onDone={selecting.done} />
    </OwnPresses>
  );
}

function SelectedWords({
  words,
  look,
  onDone,
}: {
  readonly words: string;
  readonly look: MarkdownLook;
  readonly onDone: () => void;
}) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const plain = markdownPlainText(words);
  const type = proseType(look);
  const size = type.fontSize * fontScale;
  const lineHeight = (type.lineHeight ?? type.fontSize * LINE_HEIGHT_SCALE) * fontScale;
  const bold = useBoldText();

  return (
    <View>
      <Text
        allowFontScaling={false}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[styles.unseen, { fontSize: size, lineHeight }]}
      >
        {plain}
      </Text>
      <NativeSelectableWords
        words={plain}
        fontSize={size}
        fontFamily={TEXT_FONT}
        fontWeight={bold ? BOLD_TEXT_WEIGHT : REGULAR_WEIGHT}
        lineHeight={lineHeight}
        color={colors.TEXT_BODY}
        onEnd={onDone}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
