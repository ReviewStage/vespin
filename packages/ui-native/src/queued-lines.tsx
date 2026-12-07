import { Button, HStack, Image, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { QUEUE_WORDS } from "@repo/features/agent-queue-words";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { BAR_GLASS } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { type HeldAct, HeldSwiftMenu } from "./held-menu.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const MOVE_WORDS = {
  UP: "Move up",
  DOWN: "Move down",
} as const;

const QUEUED_LINES_LARGE = 3;

const LINES_IN_SIGHT = 3;

const LARGE_ROW_PRESSES = 2.5;

export type QueuedLine = {
  readonly id: string;
  readonly words: string;
  readonly editing?: boolean | undefined;
  readonly editable?: boolean | undefined;
};

type QueuedLinesProps = {
  readonly lines: readonly QueuedLine[];
  readonly paused?: string | undefined;
  readonly onSteer?: ((id: string) => void) | undefined;
  readonly onDelete?: ((id: string) => void) | undefined;
  readonly onMove?: ((from: number, to: number) => void) | undefined;
  readonly onResume?: (() => void) | undefined;
  readonly onEdit?: ((id: string) => void) | undefined;
  readonly onCancelEdit?: ((id: string) => void) | undefined;
};

function LineAct({
  label,
  symbol,
  onPress,
}: {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button onPress={onPress} modifiers={[buttonStyle("plain"), accessibilityLabel(label)]}>
      <HStack
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        {symbol === undefined ? (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
              foregroundStyle(colors.TEXT_BODY),
            ]}
          >
            {label}
          </Text>
        ) : (
          <Image {...glyphImage(symbol)} size={glyph} color={colors.TEXT_MUTED} />
        )}
      </HStack>
    </Button>
  );
}

function QueuedActs({
  line,
  onSteer,
  onDelete,
  onCancelEdit,
}: {
  readonly line: QueuedLine;
  readonly onSteer: QueuedLinesProps["onSteer"];
  readonly onDelete: QueuedLinesProps["onDelete"];
  readonly onCancelEdit: QueuedLinesProps["onCancelEdit"];
}) {
  const { id } = line;

  if (line.editing === true) {
    return onCancelEdit === undefined ? null : (
      <LineAct label={QUEUE_WORDS.CANCEL} onPress={() => onCancelEdit(id)} />
    );
  }

  return (
    <>
      {onSteer === undefined ? null : (
        <LineAct label={QUEUE_WORDS.STEER} onPress={() => onSteer(id)} />
      )}
      {onDelete === undefined ? null : (
        <LineAct label={QUEUE_WORDS.DELETE} symbol={GLYPH.DELETE} onPress={() => onDelete(id)} />
      )}
    </>
  );
}

function heldActs(
  line: QueuedLine,
  place: number,
  count: number,
  {
    onSteer,
    onDelete,
    onMove,
    onEdit,
    onCancelEdit,
  }: Pick<QueuedLinesProps, "onSteer" | "onDelete" | "onMove" | "onEdit" | "onCancelEdit">,
): HeldAct[] {
  const { id } = line;

  if (line.editing === true) {
    return onCancelEdit === undefined
      ? []
      : [{ label: QUEUE_WORDS.CANCEL, symbol: GLYPH.REMOVE, onPress: () => onCancelEdit(id) }];
  }

  const up: HeldAct[] =
    onMove === undefined || place === 0
      ? []
      : [{ label: MOVE_WORDS.UP, symbol: GLYPH.MOVE_UP, onPress: () => onMove(place, place - 1) }];

  const down: HeldAct[] =
    onMove === undefined || place === count - 1
      ? []
      : [
          {
            label: MOVE_WORDS.DOWN,
            symbol: GLYPH.MOVE_DOWN,
            onPress: () => onMove(place, place + 1),
          },
        ];

  return [
    ...(onSteer === undefined
      ? []
      : [{ label: QUEUE_WORDS.STEER, symbol: GLYPH.STEER, onPress: () => onSteer(id) }]),
    ...(onEdit === undefined || line.editable !== true
      ? []
      : [{ label: QUEUE_WORDS.EDIT, symbol: GLYPH.RENAME, onPress: () => onEdit(id) }]),
    ...up,
    ...down,
    ...(onDelete === undefined
      ? []
      : [
          {
            label: QUEUE_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            destructive: true,
            onPress: () => onDelete(id),
          },
        ]),
  ];
}

function QueuedRow({
  line,
  acts,
  onSteer,
  onDelete,
  onCancelEdit,
}: {
  readonly line: QueuedLine;
  readonly acts: readonly HeldAct[];
  readonly onCancelEdit: QueuedLinesProps["onCancelEdit"];
  readonly onSteer: QueuedLinesProps["onSteer"];
  readonly onDelete: QueuedLinesProps["onDelete"];
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  const words = (
    <HStack spacing={SPACE_OFF_GRID.S2_5} modifiers={[frame({ minHeight: PRESS_SIZE })]}>
      <Image
        {...glyphImage(GLYPH.QUEUED)}
        size={glyph}
        color={colors.TEXT_MUTED}
        modifiers={[accessibilityHidden()]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_TITLE }),
          foregroundStyle(line.editing === true ? colors.TEXT_MUTED : colors.TEXT_BODY),
          lineLimit(large ? QUEUED_LINES_LARGE : 1),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        {line.words}
      </Text>
      {large ? null : (
        <QueuedActs line={line} onSteer={onSteer} onDelete={onDelete} onCancelEdit={onCancelEdit} />
      )}
    </HStack>
  );

  return (
    <HeldSwiftMenu acts={[...acts]}>
      {large ? (
        <VStack alignment="trailing" spacing={0}>
          {words}
          <HStack spacing={SPACE_OFF_GRID.S2_5}>
            <QueuedActs
              line={line}
              onSteer={onSteer}
              onDelete={onDelete}
              onCancelEdit={onCancelEdit}
            />
          </HStack>
        </VStack>
      ) : (
        <VStack spacing={0}>{words}</VStack>
      )}
    </HeldSwiftMenu>
  );
}

export function QueuedLines({
  lines,
  paused,
  onSteer,
  onDelete,
  onMove,
  onResume,
  onEdit,
  onCancelEdit,
}: QueuedLinesProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const press = useScaledSize(PRESS_SIZE);

  if (lines.length === 0 && paused === undefined) return null;

  const row = large ? press * LARGE_ROW_PRESSES : press;
  const rowLook = [padding({ leading: SPACE_OFF_GRID.S2_5, trailing: SPACE.S1 })];

  const stack = (
    <VStack spacing={0}>
      {lines.map((line, index) => (
        <VStack key={line.id} modifiers={rowLook}>
          <QueuedRow
            line={line}
            acts={heldActs(line, index, lines.length, {
              onSteer,
              onDelete,
              onMove,
              onEdit,
              onCancelEdit,
            })}
            onSteer={onSteer}
            onDelete={onDelete}
            onCancelEdit={onCancelEdit}
          />
        </VStack>
      ))}
    </VStack>
  );

  return (
    <VStack spacing={0} modifiers={[padding({ vertical: SPACE.S1 }), ...BAR_GLASS]}>
      {paused === undefined ? null : (
        <HStack
          spacing={SPACE_OFF_GRID.S2_5}
          modifiers={[padding({ leading: SPACE_OFF_GRID.S2_5, trailing: SPACE.S1 })]}
        >
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            ]}
          >
            {paused}
          </Text>
          {onResume === undefined ? null : (
            <LineAct label={QUEUE_WORDS.RESUME} symbol={GLYPH.PLAY} onPress={onResume} />
          )}
        </HStack>
      )}
      {lines.length > LINES_IN_SIGHT ? (
        <Scroll bar={SCROLL_BAR.APART} modifiers={[frame({ height: row * LINES_IN_SIGHT })]}>
          {stack}
        </Scroll>
      ) : (
        stack
      )}
    </VStack>
  );
}
