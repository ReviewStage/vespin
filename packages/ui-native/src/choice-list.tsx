import { Button, HStack, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityAddTraits,
  accessibilityLabel,
  animation,
  background,
  buttonStyle,
  foregroundStyle,
  frame,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { linkLabels } from "@repo/features/mention-link";
import { Pressable } from "react-native";
import { useAccessibilitySize, useReduceMotion, useScaledSize } from "./accessibility.js";
import { AskRows, ROW_MARK, type RowMark, useAskRowPadding, useRowMarkWidth } from "./ask-card.js";
import { RecommendedTag } from "./ask-recommended-tag.js";
import { CHIP_SIZE } from "./button.js";
import { useHighlightFill } from "./catch-up-highlight.js";
import { type ChoiceMedia, ChoiceMediaTiles } from "./choice-media.js";
import { font } from "./font.js";
import { BUZZ, buzz } from "./haptics.js";
import { HostedRoomInset, HostedViews } from "./hosted-views.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { markdownPlain } from "./markdown-model.js";
import { OptionChips } from "./option-chips.js";
import { PickedCheck } from "./picked-check.js";
import { useSteppedBack } from "./stepped-back.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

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

function rowMarkOf(tagged: boolean, picked: boolean): RowMark {
  if (tagged) return picked ? ROW_MARK.TAGGED_CHECK : ROW_MARK.TAG;

  return picked ? ROW_MARK.CHECK : ROW_MARK.BARE;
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
  const rowPadding = useAskRowPadding();
  const stacked = useAccessibilitySize();
  const reduceMotion = useReduceMotion();
  const highlight = useHighlightFill(picked);
  const stepped = useSteppedBack();
  const markSize = useScaledSize(MARK_SIZE.GLYPH);
  const tag = recommended ? <RecommendedTag /> : null;
  const endMark = useRowMarkWidth(rowMarkOf(recommended && !stacked, picked), markSize);

  const heard = [
    accessibilityLabel(heardAs(choice, recommended)),
    ...(picked ? [accessibilityAddTraits(["isSelected"])] : []),
  ];

  const end = (
    <>
      {stacked ? null : tag}
      {picked ? <PickedCheck /> : null}
    </>
  );

  const endPress =
    onPress === undefined ? (
      <HStack
        spacing={GLYPH_GAP.ROW}
        modifiers={[frame({ minWidth: markSize, minHeight: markSize }), endMark.measure, ...heard]}
      >
        {end}
      </HStack>
    ) : (
      <Button onPress={onPress} modifiers={[buttonStyle("plain"), ...heard]}>
        <HStack
          spacing={GLYPH_GAP.ROW}
          modifiers={[
            frame({ minWidth: markSize, minHeight: markSize }),
            endMark.measure,
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        >
          {end}
        </HStack>
      </Button>
    );

  const look = stepped ? MARKDOWN_LOOK.STEPPED_BACK : MARKDOWN_LOOK.MESSAGE;

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ...(highlight.fill === undefined ? [] : [background(highlight.fill)]),
        ...(reduceMotion ? [] : [animation(Animation.default, highlight.level)]),
      ]}
    >
      <HStack spacing={GLYPH_GAP.ROW}>
        <HostedRoomInset inset={rowPadding.horizontal * 2 + GLYPH_GAP.ROW + endMark.width}>
          <HostedViews matchContents={{ vertical: true }}>
            <Pressable accessible={false} onPress={onPress}>
              <Markdown
                words={choice.label}
                look={look}
                repository={repository}
                onOpenLink={onOpenLink}
              />
            </Pressable>
          </HostedViews>
        </HostedRoomInset>
        {endPress}
      </HStack>
      {choice.detail === undefined ? null : (
        <HostedRoomInset inset={rowPadding.horizontal * 2}>
          <HostedViews matchContents={{ vertical: true }}>
            <Pressable accessible={false} onPress={onPress}>
              <Markdown
                words={choice.detail}
                look={MARKDOWN_LOOK.LINE}
                repository={repository}
                onOpenLink={onOpenLink}
              />
            </Pressable>
          </HostedViews>
        </HostedRoomInset>
      )}
      {stacked ? tag : null}
    </VStack>
  );
}

function ChoiceMediaBlock({ media }: { readonly media: readonly ChoiceMedia[] }) {
  return (
    <HostedViews matchContents={{ vertical: true }}>
      <ChoiceMediaTiles media={media} />
    </HostedViews>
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

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      {title === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "medium" }),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        >
          {title}
        </Text>
      )}
      {buttons ? (
        <OptionChips
          size={CHIP_SIZE.BUTTON}
          options={choices.map((choice) => ({
            label: choice.label,
            recommended: recommended.includes(choice.label),
            picked: picked.includes(choice.label),
            onPress:
              onChange === undefined
                ? undefined
                : () => {
                    buzz(BUZZ.SELECTION);
                    onChange(nextPicked(picked, choice.label, multiple));
                  },
          }))}
        />
      ) : (
        <AskRows marked={false} carded={onChange === undefined}>
          {[
            ...choices.map((choice) => (
              <VStack key={choice.label} alignment="leading" spacing={0}>
                <ChoiceRow
                  choice={choice}
                  picked={picked.includes(choice.label)}
                  recommended={recommended.includes(choice.label)}
                  onPress={
                    onChange === undefined
                      ? undefined
                      : () => {
                          buzz(BUZZ.SELECTION);
                          onChange(nextPicked(picked, choice.label, multiple));
                        }
                  }
                  repository={repository}
                  onOpenLink={onOpenLink}
                />
                {choice.media === undefined || choice.media.length === 0 ? null : (
                  <ChoiceMediaBlock media={choice.media} />
                )}
              </VStack>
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
        </AskRows>
      )}
    </VStack>
  );
}
