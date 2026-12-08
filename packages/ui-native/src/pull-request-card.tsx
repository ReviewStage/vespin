import { Button, HStack, Spacer, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityIdentifier,
  buttonStyle,
  foregroundStyle,
  lineLimit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import type { PullRequestMarkState } from "@repo/features/pull-request-model";
import { Button as Act, BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { cardLook } from "./card.js";
import { font } from "./font.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { LineCounts } from "./line-counts.js";
import { type LongPressGroup, LongPressMenu } from "./list-row.js";
import { ToneGlyph } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PULL_REQUEST_CARD_ID = "pull-request-card";

export type PullRequestAct = {
  readonly label: string;
  readonly onPress: () => void;
};

type PullRequestCardProps = {
  readonly state: PullRequestMarkState;
  readonly title: string;
  readonly number?: number | undefined;
  readonly additions?: number | undefined;
  readonly deletions?: number | undefined;
  readonly acts?: readonly PullRequestAct[] | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
};

export function PullRequestCard({
  state,
  title,
  number,
  additions,
  deletions,
  acts = [],
  onOpen,
  menu = [],
}: PullRequestCardProps) {
  const colors = useColors();
  const look = PULL_REQUEST_LOOK[state];

  const card = (
    <HStack
      spacing={GLYPH_GAP.ROW}
      modifiers={[
        accessibilityIdentifier(PULL_REQUEST_CARD_ID),
        padding({ all: CARD_SIZE.PADDING }),
        ...cardLook(colors),
      ]}
    >
      <ToneGlyph glyph={look.symbol} tone={look.tone} textStyle={TYPE_ROLE.ROW_TITLE} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "medium" }),
          foregroundStyle(colors.TEXT),
          lineLimit(1),
        ]}
      >
        {number === undefined ? title : `#${number} ${title}`}
      </Text>
      <Spacer />
      {additions === undefined || deletions === undefined ? null : (
        <LineCounts additions={additions} deletions={deletions} />
      )}
    </HStack>
  );

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      <LongPressMenu groups={menu}>
        {onOpen === undefined ? (
          card
        ) : (
          <Button onPress={onOpen} modifiers={[buttonStyle("plain")]}>
            {card}
          </Button>
        )}
      </LongPressMenu>
      {acts.length === 0 ? null : (
        <HStack spacing={SPACE.S2}>
          {acts.map((act) => (
            <Act
              key={act.label}
              label={act.label}
              look={BUTTON_LOOK.OUTLINED}
              size={BUTTON_SIZE.REGULAR}
              onPress={act.onPress}
            />
          ))}
        </HStack>
      )}
    </VStack>
  );
}
