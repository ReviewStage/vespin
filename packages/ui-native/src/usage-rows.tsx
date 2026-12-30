import { Capsule, HStack, Image, Overlay, Rectangle, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityElement,
  accessibilityLabel,
  accessibilityValue,
  fixedSize,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  monospacedDigit,
  onGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import {
  CONTEXT_PART,
  type ContextPart,
  type ContextRow,
  contextRows,
  contextStats,
  rowCount,
  rowWidth,
} from "@repo/features/agent-context-model";
import {
  contextFullLine,
  contextTotalLine,
  type ModelCost,
} from "@repo/features/agent-usage-model";
import type { AgentBrief, AgentContext } from "@repo/features/agent-wire";
import { useState } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { FOLD_HEARD, FoldCaret } from "./fold-caret.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { HarnessMark } from "./marks.js";
import {
  PressedRow,
  ROW_GROUND,
  RowLead,
  VALUE_INK,
  ValueRow,
  WordsAndEnd,
} from "./settings-form.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LEAD_COLUMN, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PART_INK = {
  [CONTEXT_PART.SYSTEM_PROMPT]: "MERGED",
  [CONTEXT_PART.TOOL_DEFINITIONS]: "WORKING",
  [CONTEXT_PART.BRIEF]: "COMPLETE",
  [CONTEXT_PART.CONVERSATION]: "TEXT_MUTED",
} as const satisfies Record<ContextPart, keyof BrandColors>;

const BAR_HEIGHT = SPACE_OFF_GRID.S1_5;

function ContextBar({
  context,
  rows,
}: {
  readonly context: AgentContext;
  readonly rows: readonly ContextRow[];
}) {
  const colors = useColors();
  const [room, setRoom] = useState<number | undefined>(undefined);

  return (
    <Overlay alignment="leading">
      <Capsule
        modifiers={[
          foregroundStyle(colors.FILL_STRONG),
          frame({ height: BAR_HEIGHT }),
          onGeometryChange(({ width }) => setRoom(width)),
        ]}
      />
      <Overlay.Content>
        {room === undefined ? null : (
          <HStack
            spacing={SPACE_OFF_GRID.S0_5}
            modifiers={[
              frame({ width: room, alignment: "leading" }),
              SwiftModifiers.clipShape("capsule"),
            ]}
          >
            {rows.map((row) => (
              <Rectangle
                key={row.part}
                modifiers={[
                  foregroundStyle(colors[PART_INK[row.part]]),
                  frame({ width: (rowWidth(row, context) / 100) * room, height: BAR_HEIGHT }),
                ]}
              />
            ))}
          </HStack>
        )}
      </Overlay.Content>
    </Overlay>
  );
}

function PartRow({ row }: { readonly row: ContextRow }) {
  const colors = useColors();
  const value = rowCount(row);

  return (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        listRowBackground(colors.RAISED),
        accessibilityElement("ignore"),
        accessibilityLabel(row.label),
        accessibilityValue(value),
      ]}
    >
      <Capsule
        modifiers={[
          foregroundStyle(colors[PART_INK[row.part]]),
          frame({ width: MARK_SIZE.UNREAD, height: MARK_SIZE.UNREAD }),
        ]}
      />
      <WordsAndEnd
        words={<Text modifiers={[foregroundStyle(colors.TEXT)]}>{row.label}</Text>}
        end={<Text modifiers={[foregroundStyle(VALUE_INK), monospacedDigit()]}>{value}</Text>}
      />
    </HStack>
  );
}

export function ContextRows({
  context,
  brief,
  now,
  open,
  onToggle,
}: {
  readonly context: AgentContext;
  readonly brief: AgentBrief | undefined;
  readonly now: number;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const colors = useColors();
  const rows = contextRows(context, brief);
  const label = contextFullLine(context);
  const total = contextTotalLine(context);

  return (
    <>
      <PressedRow
        ground={ROW_GROUND.SYSTEM}
        label={label}
        value={[total, open ? FOLD_HEARD.OPEN : FOLD_HEARD.SHUT]}
        onPress={() => {
          buzz(BUZZ.SELECTION);
          onToggle();
        }}
      >
        <VStack alignment="leading" spacing={SPACE.S2}>
          <HStack>
            <WordsAndEnd
              words={
                <HStack spacing={GLYPH_GAP.REGULAR}>
                  <Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>
                  <FoldCaret folded={!open} />
                </HStack>
              }
              end={<Text modifiers={[foregroundStyle(VALUE_INK), monospacedDigit()]}>{total}</Text>}
            />
          </HStack>
          <ContextBar context={context} rows={rows} />
        </VStack>
      </PressedRow>
      {open ? rows.map((row) => <PartRow key={row.part} row={row} />) : null}
      {open
        ? contextStats(context, now).map((stat) => (
            <ValueRow key={stat.label} label={stat.label} value={stat.value} />
          ))
        : null}
    </>
  );
}

export function ModelCostRow({
  model,
  provider,
  payer,
  onApiKey,
  tokens,
  cost,
}: Omit<ModelCost, "key">) {
  const colors = useColors();
  const markSize = useScaledSize(LEAD_COLUMN.FORM.mark);
  const keySize = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  const large = useAccessibilitySize();
  const oneLine = large ? [] : [lineLimit(1)];

  const under = [
    font({ textStyle: TYPE_ROLE.ROW_LINE }),
    foregroundStyle(colors.TEXT_MUTED),
    ...oneLine,
  ];

  const heard = [payer, cost, tokens].filter((part) => part !== undefined).join(", ");

  const words = (
    <VStack alignment="leading" spacing={SPACE.S1}>
      <Text modifiers={[foregroundStyle(colors.TEXT), ...oneLine]}>{model}</Text>
      {payer === undefined ? null : (
        <HStack spacing={SPACE.S1}>
          {onApiKey ? (
            <Image {...glyphImage(GLYPH.KEY)} size={keySize} color={colors.TEXT_MUTED} />
          ) : null}
          <Text modifiers={under}>{payer}</Text>
        </HStack>
      )}
    </VStack>
  );

  const end = (
    <VStack
      alignment={large ? "leading" : "trailing"}
      spacing={SPACE.S1}
      modifiers={large ? [] : [fixedSize({ horizontal: true, vertical: false })]}
    >
      {cost === undefined ? null : (
        <Text modifiers={[foregroundStyle(colors.TEXT), monospacedDigit()]}>{cost}</Text>
      )}
      <Text modifiers={[...under, monospacedDigit()]}>{tokens}</Text>
    </VStack>
  );

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground(colors.RAISED),
        accessibilityElement("ignore"),
        accessibilityLabel(model),
        accessibilityValue(heard),
      ]}
    >
      <RowLead>
        {provider === undefined ? null : <HarnessMark provider={provider} size={markSize} />}
      </RowLead>
      <WordsAndEnd words={words} end={end} />
    </HStack>
  );
}
