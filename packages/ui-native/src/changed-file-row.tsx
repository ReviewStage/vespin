import { HStack, VStack } from "@expo/ui/swift-ui";
import {
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  truncationMode,
} from "@expo/ui/swift-ui/modifiers";
import type { AgentChangedFile, ChangedFileStatus } from "@repo/features/agent-wire";
import { CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import {
  CHANGES_COUNT,
  folderAndName,
  STATUS_LETTER,
  STATUS_WORDS,
} from "@repo/features/changed-files";
import type { ReactElement } from "react";
import { useScaledSize } from "./accessibility.js";
import { fileTypeAsset } from "./file-type-look.js";
import { font } from "./font.js";
import { GLYPH } from "./glyph.js";
import { lineCount, lineCountInk } from "./line-counts.js";
import { RowFrame, RowHead } from "./list-row.js";
import { FileTypeMark, ToneGlyph, UnreadDot } from "./marks.js";
import { Text } from "./text.js";
import { STATUS_TONE, type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import { MARK_SIZE, ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const STATUS_TONE_OF = {
  [CHANGED_FILE_STATUS.ADDED]: STATUS_TONE.COMPLETE,
  [CHANGED_FILE_STATUS.MODIFIED]: STATUS_TONE.WORKING,
  [CHANGED_FILE_STATUS.DELETED]: STATUS_TONE.DANGER,
  [CHANGED_FILE_STATUS.RENAMED]: STATUS_TONE.MERGED,
} as const satisfies Record<ChangedFileStatus, StatusTone>;

function countsHeard(file: AgentChangedFile): string {
  return `${file.additions} added, ${file.deletions} removed`;
}

export function ChangedFileRow({
  id,
  file,
  viewed = false,
}: {
  readonly id: string;
  readonly file: AgentChangedFile;
  readonly viewed?: boolean | undefined;
}) {
  const colors = useColors();
  const leadWidth = useScaledSize(MARK_SIZE.LEAD);
  const typeSize = useScaledSize(MARK_SIZE.GLYPH);
  const { folder, name } = folderAndName(file.path);

  const count = (amount: number, sign: string, ink: string) =>
    amount === 0 ? null : (
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME }),
          monospacedDigit(),
          foregroundStyle(ink),
          lineLimit(1),
        ]}
      >
        {lineCount(sign, amount)}
      </Text>
    );

  const head = (
    <RowHead
      unread={false}
      faded={viewed}
      lead={
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold", design: "monospaced" }),
            foregroundStyle(toneColor(colors, STATUS_TONE_OF[file.status])),
          ]}
        >
          {STATUS_LETTER[file.status]}
        </Text>
      }
      beside={<FileTypeMark asset={fileTypeAsset(file.path)} size={typeSize} />}
      title={name}
      ink={viewed ? colors.TEXT_MUTED : colors.TEXT_BODY}
      end={
        <HStack spacing={SPACE.S1}>
          {viewed ? <ToneGlyph glyph={GLYPH.CHECK} tone={STATUS_TONE.NEUTRAL} hidden /> : null}
          {count(file.additions, "+", lineCountInk(colors, CHANGES_COUNT.ADDED))}
          {count(file.deletions, "−", lineCountInk(colors, CHANGES_COUNT.REMOVED))}
        </HStack>
      }
    />
  );

  const row: ReactElement =
    folder === "" ? (
      head
    ) : (
      <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
        {head}
        <HStack spacing={ROW_INSET.GUTTER}>
          <UnreadDot unread={false} />
          <HStack spacing={SPACE_OFF_GRID.S2_5}>
            <HStack modifiers={[frame({ width: leadWidth })]}>{null}</HStack>
            <HStack modifiers={[frame({ width: typeSize })]}>{null}</HStack>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.TIME }),
                foregroundStyle(colors.TEXT_MUTED),
                lineLimit(1),
                truncationMode("head"),
              ]}
            >
              {folder}
            </Text>
          </HStack>
        </HStack>
      </VStack>
    );

  return (
    <RowFrame
      id={id}
      row={row}
      heard={{
        label: name,
        value: [folder, STATUS_WORDS[file.status], countsHeard(file), viewed && "Viewed"],
      }}
    />
  );
}
