import { Button, HStack, Spacer, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  background,
  buttonStyle,
  foregroundStyle,
  lineLimit,
  padding,
  strokeBorder,
} from "@expo/ui/swift-ui/modifiers";
import type { PullRequestMarkState } from "@repo/features/pull-request-model";
import { Button as Act, BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { font } from "./font.js";
import { PULL_REQUEST_LOOK } from "./inbox-line-model.js";
import { LineCounts } from "./line-counts.js";
import { type LongPressGroup, LongPressMenu } from "./list-row.js";
import { ToneGlyph } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const HAIRLINE = 0.5;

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
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        accessibilityIdentifier(PULL_REQUEST_CARD_ID),
        padding({ horizontal: SPACE.S3, vertical: SPACE_OFF_GRID.S2_5 }),
        background(
          colors.SURFACE,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
        ),
        strokeBorder({
          content: colors.CHIP_EDGE,
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
          shape: "roundedRectangle",
          cornerRadius: RADIUS.L,
          style: { lineWidth: HAIRLINE },
        }),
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
        <HStack spacing={SPACE_OFF_GRID.S1_5}>
          {acts.map((act) => (
            <Act
              key={act.label}
              label={act.label}
              look={BUTTON_LOOK.BORDERED}
              size={BUTTON_SIZE.REGULAR}
              onPress={act.onPress}
            />
          ))}
        </HStack>
      )}
    </VStack>
  );
}
