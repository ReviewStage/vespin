import { VERSION_CHANGE_HEARD } from "@repo/features/description-history-words";
import { VERSION_CHANGE } from "@repo/features/description-version-change";
import type { VersionUnit } from "@repo/features/description-version-diff";
import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { type ReactNode, useContext, useRef } from "react";
import {
  type GestureResponderEvent,
  type HostInstance,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useScaledSize } from "./accessibility.js";
import type { ReactionPill } from "./button.js";
import { ContextMenu } from "./context-menu.js";
import { GLYPH } from "./glyph.js";
import { useRowInset } from "./layout-margin.js";
import { Markdown, type MarkdownFile, type MarkdownVideo } from "./markdown.js";
import { MARKDOWN_LOOK, type MarkedWords } from "./markdown-model.js";
import { NativeGlyph } from "./native-glyph.js";
import { RowWords } from "./native-row-parts.js";
import { NativeText } from "./native-text.js";
import type { PictureRef } from "./picture-source.js";
import { usePlaceholderDrawn } from "./placeholder-scope.js";
import { Press } from "./press.js";
import { ReactionPillChips } from "./reaction-chips.js";
import type { LongPressGroup, RowAction } from "./row-menu-model.js";
import { RowGroupedContext } from "./row-open.js";
import { type BrandColors, clearOf, useColors } from "./tokens/colors.js";
import {
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS,
  RULED_WORDS_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const OPENS_NOTHING = (): void => undefined;

const WORDS_SKELETON = {
  LINES: [
    "Xxxxx xxx xxxxxx xxxx xxxxxxx xxxx xxx xxxxx xxxxxxx",
    "Xxxx xxxxx xxxxxxxx xxx xxxx xxxxx xxxxxx",
    "Xxxxxxx xxx xxxx xxxxx",
  ],
} as const;

type WordsComments = {
  readonly count: number;
  readonly heard: string;
  readonly onOpen: () => void;
};

type WordsRowProps = {
  readonly words: string;
  readonly repository?: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
  readonly menuActions?: readonly RowAction[] | undefined;
  readonly comments?: WordsComments | undefined;
  readonly last?: boolean | undefined;
  readonly pictureSource?: ((written: string) => PictureRef | null | undefined) | undefined;
  readonly videoAt?: ((written: string) => MarkdownVideo | undefined) | undefined;
  readonly fileAt?: ((written: string) => MarkdownFile | undefined) | undefined;
  readonly githubWords?: boolean | undefined;
  readonly change?: VersionUnit["change"] | undefined;
  readonly onPressAt?: ((x: number, y: number) => void) | undefined;
  readonly placeholder?: string | undefined;
  readonly edge?: WordsEdge | undefined;
  readonly menuGroups?: readonly LongPressGroup[] | undefined;
  readonly reactions?: readonly ReactionPill[] | undefined;
  readonly folded?: boolean | undefined;
  readonly marked?: readonly MarkedWords[] | undefined;
  readonly onOpenMarked?: ((id: string) => void) | undefined;
  readonly reading?: string | undefined;
};

export function WordsRowSkeleton({ heard }: { readonly heard: string }) {
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SKELETON, true);

  return <WordsRow words="" onOpenLink={OPENS_NOTHING} reading={heard} />;
}

export function FieldRow({ children }: { readonly children: ReactNode }) {
  return <View style={styles.field}>{children}</View>;
}

export const WORDS_EDGE = {
  PAGE: "page",
  ROWS: "rows",
} as const;

export type WordsEdge = (typeof WORDS_EDGE)[keyof typeof WORDS_EDGE];

const FOLDED_HEIGHT = LAYOUT_SIZE.FOLDED_DESCRIPTION;

const FOLD_FADE = LAYOUT_SIZE.FOLD_FADE;

const CHANGE_BAR = {
  [VERSION_CHANGE.ADDED]: { color: "COMPLETE", dimmed: false },
  [VERSION_CHANGE.CHANGED]: { color: "COMPLETE", dimmed: false },
  [VERSION_CHANGE.REMOVED]: { color: "DANGER", dimmed: true },
} as const satisfies Record<
  keyof typeof VERSION_CHANGE_HEARD,
  { readonly color: keyof BrandColors; readonly dimmed: boolean }
>;

const STRUCK_OPACITY = 0.62;

const CHANGE_BAR_WIDTH = MARK_SIZE.CHANGE_BAR;

function unlaid(box: DOMRect): boolean {
  return box.width === 0 && box.height === 0;
}

function pressWithin(event: GestureResponderEvent, frame: HostInstance | null) {
  const { locationX, locationY } = event.nativeEvent;
  let under: HostInstance["parentElement"] = event.target instanceof Object ? event.target : null;

  while (under !== null && unlaid(under.getBoundingClientRect())) under = under.parentElement;

  if (frame === null || under === null) return { x: locationX, y: locationY };

  const from = frame.getBoundingClientRect();
  const at = under.getBoundingClientRect();

  return { x: at.left - from.left + locationX, y: at.top - from.top + locationY };
}

const styles = StyleSheet.create({
  field: { paddingHorizontal: SPACE.S4, paddingTop: SPACE.S1, paddingBottom: SPACE.S5 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE_OFF_GRID.S2_5,
    paddingTop: SPACE.S1,
  },
  parts: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: SPACE.S1 },
  folded: { overflow: "hidden" },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: FOLD_FADE },
  skeleton: { alignSelf: "flex-start", borderRadius: RADIUS.S, overflow: "hidden" },
  skeletonWords: { color: "transparent", fontSize: ROLE_SIZE.ROW_TITLE },
  comments: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
    paddingTop: SPACE.S1,
    minWidth: PRESS_SIZE,
    justifyContent: "center",
  },
  changed: { paddingLeft: RULED_WORDS_INSET },
  bar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: CHANGE_BAR_WIDTH,
    borderRadius: RADIUS.PILL,
  },
  struck: { opacity: STRUCK_OPACITY },
});

function ChangedWords({
  change,
  children,
}: {
  readonly change: VersionUnit["change"];
  readonly children: ReactNode;
}) {
  const colors = useColors();

  if (change === VERSION_CHANGE.SAME) return children;
  const bar = CHANGE_BAR[change];

  return (
    <View style={styles.changed}>
      <View
        accessible
        accessibilityLabel={VERSION_CHANGE_HEARD[change]}
        style={[styles.bar, { backgroundColor: colors[bar.color] }]}
      />
      <View style={bar.dimmed ? styles.struck : undefined}>{children}</View>
    </View>
  );
}

function SkeletonWords({ heard }: { readonly heard: string }) {
  const colors = useColors();

  return (
    <View accessible accessibilityLabel={heard} style={styles.parts}>
      {WORDS_SKELETON.LINES.map((line) => (
        <View key={line} style={[styles.skeleton, { backgroundColor: colors.CHIP_EDGE }]}>
          <NativeText numberOfLines={1} style={styles.skeletonWords}>
            {line}
          </NativeText>
        </View>
      ))}
    </View>
  );
}

function CommentCount({ comments }: { readonly comments: WordsComments }) {
  const colors = useColors();

  return (
    <Press
      onPress={comments.onOpen}
      accessibilityRole="button"
      accessibilityLabel={comments.heard}
      hitSlop={{ bottom: Math.max(0, PRESS_SIZE - useScaledSize(MARK_SIZE.LEAD)) }}
      style={styles.comments}
    >
      <NativeGlyph glyph={GLYPH.COMMENT} size={MARK_SIZE.INLINE_GLYPH} color={colors.TEXT_MUTED} />
      <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} figures>
        {String(comments.count)}
      </RowWords>
    </Press>
  );
}

export function WordsRow({
  words,
  repository,
  onOpenLink,
  menuActions = [],
  comments,
  last = true,
  pictureSource,
  videoAt,
  fileAt,
  githubWords,
  change = VERSION_CHANGE.SAME,
  onPressAt,
  placeholder,
  folded = false,
  menuGroups = [],
  reactions = [],
  edge = WORDS_EDGE.PAGE,
  marked,
  onOpenMarked,
  reading,
}: WordsRowProps) {
  const colors = useColors();
  const inset = useRowInset();
  const grouped = useContext(RowGroupedContext);
  const foldedHeight = useScaledSize(FOLDED_HEIGHT);
  const pressed = useRef<HostInstance>(null);
  const blank = placeholder !== undefined && words.trim() === "";
  const ground = grouped ? colors.GROUPED : colors.GROUND;
  const rows = edge === WORDS_EDGE.ROWS;

  const drawn =
    reading === undefined ? (
      <ContextMenu groups={[menuActions, ...menuGroups]}>
        <Pressable
          ref={pressed}
          accessible={blank}
          accessibilityRole={blank ? "button" : undefined}
          accessibilityLabel={blank ? placeholder : undefined}
          disabled={onPressAt === undefined}
          onPress={(event) => {
            const { x, y } = pressWithin(event, pressed.current);
            onPressAt?.(x, y);
          }}
        >
          <ChangedWords change={change}>
            <Markdown
              words={blank ? placeholder : words}
              look={blank ? MARKDOWN_LOOK.STEPPED_BACK : undefined}
              repository={repository}
              onOpenLink={onOpenLink}
              pictureSource={pictureSource}
              videoAt={videoAt}
              fileAt={fileAt}
              githubWords={githubWords}
              marked={marked}
              onOpenMarked={onOpenMarked}
              headings
              diagrams
            />
          </ChangedWords>
        </Pressable>
      </ContextMenu>
    ) : (
      <SkeletonWords heard={reading} />
    );

  return (
    <View
      style={[
        styles.row,
        {
          paddingLeft: rows ? inset.lead : SPACE.S4,
          paddingRight: rows ? inset.margin : SPACE.S4,
          paddingBottom: last ? SPACE.S5 : SPACE.S1,
        },
      ]}
    >
      <View style={styles.parts}>
        {folded ? (
          <View style={[styles.folded, { maxHeight: foldedHeight }]}>
            {drawn}
            <View
              pointerEvents="none"
              style={[
                styles.fade,
                { backgroundImage: `linear-gradient(to bottom, ${clearOf(ground)}, ${ground})` },
              ]}
            />
          </View>
        ) : (
          drawn
        )}
        <ReactionPillChips pills={reactions} />
      </View>
      {comments === undefined || comments.count === 0 ? null : <CommentCount comments={comments} />}
    </View>
  );
}
