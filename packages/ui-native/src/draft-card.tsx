import {
  DRAFT_KIND,
  DRAFT_MARK,
  DRAFT_RUN,
  DRAFT_WORDS,
  type Draft,
  type DraftKind,
  type DraftMark,
  type DraftRun,
  draftCopy,
} from "@repo/features/draft-text";
import { SymbolView } from "expo-symbols";
import { type AccessibilityActionEvent, StyleSheet, type TextStyle, View } from "react-native";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { useKeeping } from "./held-menu.js";
import { INLINE_CODE_SCALE } from "./inline-code-model.js";
import { KEEP_ACT, KEEP_SYMBOL } from "./keep-model.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE, RADIUS_OFF_GRID, SPACE_OFF_GRID } from "./tokens/space.js";
import { MONOSPACE_FONT, PROSE_SIZE, ROLE_SIZE } from "./tokens/type.js";

const DRAFT_GLYPH = {
  [DRAFT_KIND.SLACK]: GLYPH.DRAFT_SLACK,
  [DRAFT_KIND.EMAIL]: GLYPH.DRAFT_EMAIL,
  [DRAFT_KIND.DRAFT]: GLYPH.DRAFT_WRITTEN,
} as const satisfies Record<DraftKind, Glyph>;

const MARK_LOOK = {
  [DRAFT_MARK.BOLD]: { fontWeight: "600" },
  [DRAFT_MARK.ITALIC]: { fontStyle: "italic" },
  [DRAFT_MARK.STRIKE]: { textDecorationLine: "line-through" },
  [DRAFT_MARK.CODE]: { fontFamily: MONOSPACE_FONT, fontSize: PROSE_SIZE * INLINE_CODE_SCALE },
} as const satisfies Record<DraftMark, TextStyle>;

const BAR_PADDING = SPACE_OFF_GRID.S1_5;

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS_OFF_GRID.BLOCK,
    overflow: "hidden",
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE_OFF_GRID.S1_5,
    paddingHorizontal: SPACE_OFF_GRID.S2_5,
    paddingVertical: BAR_PADDING,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barWords: { flex: 1 },
  copy: {
    minWidth: PRESS_SIZE,
    minHeight: PRESS_SIZE,
    marginVertical: -BAR_PADDING,
    marginEnd: -SPACE_OFF_GRID.S2_5,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { padding: SPACE_OFF_GRID.S2_5 },
});

const OPEN_WORD = "Open";

type DraftLink = { readonly name: string; readonly label: string; readonly url: string };

function runsWords(runs: readonly DraftRun[]): string {
  return runs.map((run) => (run.kind === DRAFT_RUN.TEXT ? run.text : runsWords(run.runs))).join("");
}

function draftLinks(runs: readonly DraftRun[], found: DraftLink[] = []): DraftLink[] {
  for (const run of runs) {
    if (run.kind === DRAFT_RUN.LINK) {
      found.push({
        name: `open-${found.length}`,
        label: `${OPEN_WORD} ${runsWords(run.runs) || run.url}`,
        url: run.url,
      });
    }

    if (run.kind !== DRAFT_RUN.TEXT) draftLinks(run.runs, found);
  }

  return found;
}

function copyName(what: string): string {
  return `Copy ${what}`;
}

function CopyPress({
  what,
  onPress,
  colors,
}: {
  readonly what: string;
  readonly onPress: () => void;
  readonly colors: BrandColors;
}) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={copyName(what)}
      style={styles.copy}
    >
      <SymbolView
        name={glyphSymbol(KEEP_SYMBOL[KEEP_ACT.COPY])}
        size={MARK_SIZE.GLYPH}
        tintColor={colors.TEXT_MUTED}
      />
    </Press>
  );
}

function DraftRuns({
  runs,
  onOpenLink,
  colors,
}: {
  readonly runs: readonly DraftRun[];
  readonly onOpenLink: (address: string) => void;
  readonly colors: BrandColors;
}) {
  return runs.map((run, at) => {
    if (run.kind === DRAFT_RUN.TEXT) return <Text key={at}>{run.text}</Text>;
    const inner = <DraftRuns runs={run.runs} onOpenLink={onOpenLink} colors={colors} />;

    if (run.kind === DRAFT_RUN.MARK) {
      const code = run.mark === DRAFT_MARK.CODE && { backgroundColor: colors.FILL_STRONG };

      return (
        <Text key={at} style={[MARK_LOOK[run.mark], code]}>
          {inner}
        </Text>
      );
    }

    return (
      <Text
        key={at}
        onPress={() => onOpenLink(run.url)}
        accessibilityRole="link"
        style={{ color: colors.TEXT_BODY, textDecorationLine: "underline" }}
      >
        {inner}
      </Text>
    );
  });
}

export function DraftCard({
  draft,
  onOpenLink,
}: {
  readonly draft: Draft;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const keeping = useKeeping();
  const edge = { borderColor: colors.CHIP_EDGE };
  const quiet = { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED };
  const { subject } = draft;
  const links = draftLinks(draft.runs);

  const linkActions =
    links.length === 0
      ? {}
      : {
          accessibilityActions: links.map(({ name, label }) => ({ name, label })),
          onAccessibilityAction: (event: AccessibilityActionEvent) => {
            const link = links.find(({ name }) => name === event.nativeEvent.actionName);

            if (link !== undefined) onOpenLink(link.url);
          },
        };

  return (
    <View style={[styles.card, edge, { backgroundColor: colors.SURFACE }]}>
      <View style={[styles.bar, edge, { backgroundColor: colors.WELL }]}>
        <SymbolView
          name={glyphSymbol(DRAFT_GLYPH[draft.kind])}
          size={MARK_SIZE.GLYPH}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        <Text style={[styles.barWords, quiet]}>{DRAFT_WORDS.TITLE[draft.kind]}</Text>
        {keeping === undefined ? null : (
          <CopyPress
            what={DRAFT_WORDS.COPY_WHAT.BODY}
            onPress={() => keeping.copyRich(draftCopy(draft))}
            colors={colors}
          />
        )}
      </View>
      {subject === undefined ? null : (
        <View style={[styles.bar, edge]}>
          <Text style={quiet}>{DRAFT_WORDS.SUBJECT}</Text>
          <Text selectable style={[styles.barWords, { fontSize: PROSE_SIZE, color: colors.TEXT }]}>
            {subject}
          </Text>
          {keeping === undefined ? null : (
            <CopyPress
              what={DRAFT_WORDS.COPY_WHAT.SUBJECT}
              onPress={() => keeping.copyWords(subject)}
              colors={colors}
            />
          )}
        </View>
      )}
      <View style={styles.body}>
        <Text selectable style={{ fontSize: PROSE_SIZE, color: colors.TEXT }} {...linkActions}>
          <DraftRuns runs={draft.runs} onOpenLink={onOpenLink} colors={colors} />
        </Text>
      </View>
    </View>
  );
}
