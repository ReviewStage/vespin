import { Button, HStack, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { linkLabels } from "@repo/features/mention-link";
import { Pressable } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { AskRows, RecommendedTag, useAskRowPadding } from "./ask-card.js";
import { type ChoiceMedia, ChoiceMediaTiles } from "./choice-media.js";
import { font } from "./font.js";
import { HostedViews } from "./hosted-views.js";
import { MARKDOWN_LOOK, Markdown } from "./markdown.js";
import { PickedCheck } from "./picked-check.js";
import { useSteppedBack } from "./stepped-back.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export type Choice = {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly media?: readonly ChoiceMedia[] | undefined;
};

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
  const stepped = useSteppedBack();
  const markSize = useScaledSize(MARK_SIZE.GLYPH);
  const tag = recommended ? <RecommendedTag /> : null;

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

  return (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[
        padding(rowPadding),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      <VStack alignment="leading" spacing={SPACE.TIGHT}>
        <HostedViews matchContents={{ vertical: true }}>
          <Pressable accessible={false} onPress={onPress} style={{ gap: 2 }}>
            <Markdown
              words={choice.label}
              look={stepped ? MARKDOWN_LOOK.STEPPED_BACK : MARKDOWN_LOOK.MESSAGE}
              repository={repository}
              onOpenLink={onOpenLink}
            />
            {choice.detail === undefined ? null : (
              <Markdown
                words={choice.detail}
                look={MARKDOWN_LOOK.LINE}
                repository={repository}
                onOpenLink={onOpenLink}
              />
            )}
          </Pressable>
        </HostedViews>
        {stacked ? tag : null}
      </VStack>
      {onPress === undefined ? (
        <HStack
          spacing={SPACE.ROW}
          modifiers={[frame({ minWidth: markSize, minHeight: markSize }), ...heard]}
        >
          {end}
        </HStack>
      ) : (
        <Button onPress={onPress} modifiers={[buttonStyle("plain"), ...heard]}>
          <HStack
            spacing={SPACE.ROW}
            modifiers={[
              frame({ minWidth: markSize, minHeight: markSize }),
              SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
            ]}
          >
            {end}
          </HStack>
        </Button>
      )}
    </HStack>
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
    repository,
    onOpenLink,
  } = props;

  const colors = useColors();

  return (
    <VStack alignment="leading" spacing={SPACE.TIGHT * 2}>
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
                    : () => onChange(nextPicked(picked, choice.label, multiple))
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
                  onPress={none.onPress}
                  repository={repository}
                  onOpenLink={onOpenLink}
                />,
              ]),
        ]}
      </AskRows>
    </VStack>
  );
}
