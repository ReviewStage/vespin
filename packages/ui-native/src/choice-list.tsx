import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { linkLabels } from "@repo/features/mention-link";
import { Pressable, StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { NativeRecommendedTag } from "./ask-recommended-tag.js";
import { AskRowList, useAskRowStyle } from "./ask-rows.js";
import { ChoiceButtons } from "./choice-buttons.js";
import { type ChoiceMedia, ChoiceMediaTiles } from "./choice-media.js";
import { BUZZ, buzz } from "./haptics.js";
import { PictureSetProvider } from "./held-menu.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { markdownPlain } from "./markdown-model.js";
import { NativeText as Text } from "./native-text.js";
import { NativePickedCheck } from "./picked-check.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { useSteppedBack } from "./stepped-back.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, ROW_INSET, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const END_REACH = { top: ROW_INSET.VERTICAL, bottom: ROW_INSET.VERTICAL } as const;

const styles = StyleSheet.create({
  list: { gap: SPACE.S2 },
  title: { fontSize: ROLE_SIZE.TIME, fontWeight: "500" },
  choice: { gap: SPACE.S1 },
  head: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.ROW },
  words: { flexGrow: 1, flexShrink: 1 },
  end: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.ROW },
});

export type Choice = {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly media?: readonly ChoiceMedia[] | undefined;
};

export const CHOICE_LIST_LOOK = {
  ROWS: "rows",
  BUTTONS: "buttons",
} as const;

export type ChoiceListLook = (typeof CHOICE_LIST_LOOK)[keyof typeof CHOICE_LIST_LOOK];

export type NoneChoice = {
  readonly label: string;
  readonly picked: boolean;
  readonly onPress?: (() => void) | undefined;
};

type ChoiceListProps = {
  readonly choices: readonly Choice[];
  readonly recommended?: readonly string[] | undefined;
  readonly picked: readonly string[];
  readonly multiple?: boolean | undefined;
  readonly onChange?: ((picked: readonly string[]) => void) | undefined;
  readonly title?: string | undefined;
  readonly none?: NoneChoice | undefined;
  readonly look?: ChoiceListLook | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
};

function nextPicked(
  picked: readonly string[],
  label: string,
  multiple: boolean,
): readonly string[] {
  if (picked.includes(label)) return picked.filter((each) => each !== label);

  return multiple ? [...picked, label] : [label];
}

function fitsButton(choice: Choice, repository: string | null): boolean {
  return (
    choice.detail === undefined &&
    (choice.media === undefined || choice.media.length === 0) &&
    markdownPlain(choice.label, repository)
  );
}

function heardAs(choice: Choice, recommended: boolean): string {
  const detail = choice.detail === undefined ? undefined : linkLabels(choice.detail);

  return [linkLabels(choice.label), recommended ? RECOMMENDED : undefined, detail]
    .filter((part) => part !== undefined)
    .join(", ");
}

function ChoiceRow({
  choice,
  picked,
  recommended,
  onPress,
  repository,
  onOpenLink,
}: {
  readonly choice: Choice;
  readonly picked: boolean;
  readonly recommended: boolean;
  readonly onPress: (() => void) | undefined;
  readonly repository: string | null | undefined;
  readonly onOpenLink: (address: string) => void;
}) {
  const row = useAskRowStyle();
  const stacked = useAccessibilitySize();
  const stepped = useSteppedBack();
  const markSize = useScaledSize(MARK_SIZE.GLYPH);
  const tag = recommended ? <NativeRecommendedTag /> : null;

  const end = {
    accessibilityLabel: heardAs(choice, recommended),
    accessibilityState: { selected: picked },
    style: [styles.end, { minWidth: markSize, minHeight: markSize }],
  };

  const marks = (
    <>
      {stacked ? null : tag}
      {picked ? <NativePickedCheck /> : null}
    </>
  );

  return (
    <View style={[styles.choice, row]}>
      <View style={styles.head}>
        <Pressable
          accessible={false}
          disabled={onPress === undefined}
          onPress={onPress}
          style={styles.words}
        >
          <Markdown
            words={choice.label}
            look={stepped ? MARKDOWN_LOOK.STEPPED_BACK : MARKDOWN_LOOK.MESSAGE}
            repository={repository}
            onOpenLink={onOpenLink}
          />
        </Pressable>
        {onPress === undefined ? (
          <View accessible {...end}>
            {marks}
          </View>
        ) : (
          <Press onPress={onPress} hitSlop={END_REACH} accessibilityRole="button" {...end}>
            {marks}
          </Press>
        )}
      </View>
      {choice.detail === undefined ? null : (
        <Pressable accessible={false} disabled={onPress === undefined} onPress={onPress}>
          <Markdown
            words={choice.detail}
            look={MARKDOWN_LOOK.LINE}
            repository={repository}
            onOpenLink={onOpenLink}
          />
        </Pressable>
      )}
      {stacked ? tag : null}
    </View>
  );
}

export function ChoiceList(props: ChoiceListProps) {
  const {
    choices,
    recommended = [],
    picked,
    multiple = false,
    onChange,
    title,
    none,
    look = CHOICE_LIST_LOOK.ROWS,
    repository,
    onOpenLink,
  } = props;

  const colors = useColors();

  const buttons =
    look === CHOICE_LIST_LOOK.BUTTONS &&
    none === undefined &&
    choices.every((choice) => fitsButton(choice, repository ?? null));

  const pressOf = (label: string) =>
    onChange === undefined
      ? undefined
      : () => {
          buzz(BUZZ.SELECTION);
          onChange(nextPicked(picked, label, multiple));
        };

  return (
    <ReplayPrivate style={styles.list}>
      {title === undefined ? null : (
        <Text style={[styles.title, { color: colors.TEXT_MUTED }]}>{title}</Text>
      )}
      {buttons ? (
        <ChoiceButtons
          options={choices.map((choice) => ({
            label: choice.label,
            recommended: recommended.includes(choice.label),
            picked: picked.includes(choice.label),
            onPress: pressOf(choice.label),
          }))}
        />
      ) : (
        <PictureSetProvider apart>
          <AskRowList marked={false} carded={onChange === undefined}>
            {[
              ...choices.map((choice) => (
                <View key={choice.label}>
                  <ChoiceRow
                    choice={choice}
                    picked={picked.includes(choice.label)}
                    recommended={recommended.includes(choice.label)}
                    onPress={pressOf(choice.label)}
                    repository={repository}
                    onOpenLink={onOpenLink}
                  />
                  {choice.media === undefined || choice.media.length === 0 ? null : (
                    <ChoiceMediaTiles option={linkLabels(choice.label)} media={choice.media} />
                  )}
                </View>
              )),
              ...(none === undefined
                ? []
                : [
                    <ChoiceRow
                      key={none.label}
                      choice={{ label: none.label }}
                      picked={none.picked}
                      recommended={false}
                      onPress={
                        none.onPress === undefined
                          ? undefined
                          : () => {
                              buzz(BUZZ.SELECTION);
                              none.onPress?.();
                            }
                      }
                      repository={repository}
                      onOpenLink={onOpenLink}
                    />,
                  ]),
            ]}
          </AskRowList>
        </PictureSetProvider>
      )}
    </ReplayPrivate>
  );
}
