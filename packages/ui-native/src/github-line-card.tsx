import {
  CONCLUSION_WORDS,
  type GitHubLineFold,
  githubCheckState,
} from "@repo/features/transcript-lines";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { GLYPH, glyphSymbol, type MarkLook } from "./glyph.js";
import { CopyWordsMenu, MessageWords } from "./held-menu.js";
import { Markdown } from "./markdown.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { CHECK_LOOK, githubLineLook } from "./pull-request-look.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { MONOSPACE_FONT, ROLE_SIZE } from "./tokens/type.js";

const HEARD = {
  COLLAPSED: "Collapsed",
  HINT: "Shows or hides what GitHub said",
  OPEN_ON_GITHUB: { name: "openOnGitHub", label: "Open on GitHub" },
} as const;

const CARD_PADDING = SPACE_OFF_GRID.S2_5;

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.L,
    overflow: "hidden",
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S2,
    minHeight: LAYOUT_SIZE.CARD_LINE,
    paddingHorizontal: CARD_PADDING,
    paddingVertical: SPACE_OFF_GRID.S1_5,
  },
  headWords: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.S1, minWidth: 0 },
  wrapped: { flexWrap: "wrap" },
  chip: {
    flexShrink: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.S,
    paddingHorizontal: SPACE.S1,
  },
  body: {
    gap: SPACE_OFF_GRID.S2_5,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: CARD_PADDING,
  },
  comment: { gap: SPACE.S1 },
  where: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S1_5 },
  check: { flexDirection: "row", alignItems: "center", gap: SPACE.S2 },
});

function LookGlyph({ look, size }: { readonly look: MarkLook; readonly size: number }) {
  const colors = useColors();

  return (
    <SymbolView
      name={glyphSymbol(look.symbol)}
      size={size}
      tintColor={toneColor(colors, look.tone)}
      accessibilityElementsHidden
    />
  );
}

function FoldBody({
  fold,
  width,
  repository,
  onOpenLink,
}: {
  readonly fold: GitHubLineFold;
  readonly width: number;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const words = width - CARD_PADDING - CARD_PADDING;

  return (
    <View style={[styles.body, { borderTopColor: colors.CHIP_EDGE }]}>
      {fold.said === "" ? null : (
        <Markdown
          words={fold.said}
          repository={repository}
          onOpenLink={onOpenLink}
          width={words}
          githubWords
        />
      )}
      {fold.comments.map((comment, at) => (
        <View key={`${at}`} style={styles.comment}>
          <Press
            onPress={() => onOpenLink(comment.url)}
            accessibilityRole="link"
            style={styles.where}
          >
            <SymbolView
              name={glyphSymbol(GLYPH.FILE)}
              size={glyph}
              tintColor={colors.TEXT_MUTED}
              accessibilityElementsHidden
            />
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontSize: ROLE_SIZE.TIME,
                fontFamily: MONOSPACE_FONT,
                color: colors.TEXT_BODY,
              }}
            >
              {comment.path}
            </Text>
            {comment.line === undefined ? null : (
              <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
                L{comment.line}
              </Text>
            )}
          </Press>
          {comment.body === "" ? null : (
            <Markdown
              words={comment.body}
              repository={repository}
              onOpenLink={onOpenLink}
              width={words}
              githubWords
            />
          )}
        </View>
      ))}
      {fold.checks.map((check, at) => (
        <Press
          key={`${at}`}
          disabled={check.url === undefined}
          onPress={() => (check.url === undefined ? undefined : onOpenLink(check.url))}
          accessibilityLabel={`${check.name}, ${CONCLUSION_WORDS[check.conclusion]}`}
          style={styles.check}
        >
          <LookGlyph look={CHECK_LOOK[githubCheckState(check.conclusion)]} size={glyph} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT }}
          >
            {check.name}
          </Text>
          <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
            {CONCLUSION_WORDS[check.conclusion]}
          </Text>
        </Press>
      ))}
    </View>
  );
}

export function GitHubLineCard({
  fold,
  open,
  copy,
  width,
  repository,
  onToggle,
  onOpenLink,
}: {
  readonly fold: GitHubLineFold;
  readonly open: boolean;
  readonly copy: string;
  readonly width: number;
  readonly repository: string | null | undefined;
  readonly onToggle: () => void;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const chevron = useScaledSize(MARK_SIZE.CHEVRON);
  const lines = large ? undefined : 1;
  const openPage = () => onOpenLink(fold.page);

  return (
    <CopyWordsMenu words={copy} width={width}>
      <View
        style={[styles.card, { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE }]}
      >
        <MessageWords inset={CARD_PADDING}>
          <>
            <Press
              disabled={!fold.folds}
              onPress={onToggle}
              accessibilityRole={fold.folds ? "button" : undefined}
              accessibilityState={fold.folds ? { expanded: open } : undefined}
              accessibilityLabel={fold.heard}
              accessibilityValue={fold.folds && !open ? { text: HEARD.COLLAPSED } : undefined}
              accessibilityHint={fold.folds ? HEARD.HINT : undefined}
              accessibilityActions={[HEARD.OPEN_ON_GITHUB]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === HEARD.OPEN_ON_GITHUB.name) openPage();
              }}
              style={styles.head}
            >
              {fold.folds ? (
                <SymbolView
                  name={glyphSymbol(open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
                  size={chevron}
                  tintColor={colors.TEXT_MUTED}
                  style={{ width: glyph, height: glyph }}
                  accessibilityElementsHidden
                />
              ) : null}
              <LookGlyph look={githubLineLook(fold.mark)} size={glyph} />
              <View style={[styles.headWords, large ? styles.wrapped : null]}>
                {fold.by === undefined ? null : (
                  <Text
                    numberOfLines={lines}
                    style={{
                      flexShrink: 0,
                      maxWidth: "45%",
                      fontSize: ROLE_SIZE.ROW_LINE,
                      fontWeight: "600",
                      color: colors.TEXT,
                    }}
                  >
                    {fold.by}
                  </Text>
                )}
                <Text
                  numberOfLines={lines}
                  style={{ flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
                >
                  {fold.does}
                </Text>
                <Press
                  onPress={openPage}
                  style={[
                    styles.chip,
                    { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_BODY, fontWeight: "500" }}
                  >
                    {fold.target}
                  </Text>
                </Press>
              </View>
              {fold.count === undefined ? null : (
                <Text
                  numberOfLines={lines}
                  style={{
                    flexShrink: 1000,
                    fontSize: ROLE_SIZE.ROW_LINE,
                    color: colors.TEXT_MUTED,
                  }}
                >
                  {fold.count}
                </Text>
              )}
            </Press>
            {open ? (
              <FoldBody fold={fold} width={width} repository={repository} onOpenLink={onOpenLink} />
            ) : null}
          </>
        </MessageWords>
      </View>
    </CopyWordsMenu>
  );
}
