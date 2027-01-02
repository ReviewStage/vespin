import { STATUS_TONE, type StatusTone } from "@repo/brand/status-tone";
import {
  type AgentChangedFile,
  CHANGED_FILE_STATUS,
  type ChangedFileStatus,
} from "@repo/features/agent-wire";
import {
  CHANGES_COUNT,
  folderAndName,
  STATUS_LETTER,
  STATUS_WORDS,
} from "@repo/features/changed-files";
import { Image, StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { fileTypeAsset } from "./file-type-look.js";
import { GLYPH } from "./glyph.js";
import { LINE_SIGN, lineCount, lineCountInk } from "./line-counts.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowHead } from "./native-row-head.js";
import { NativeToneGlyph, RowWords } from "./native-row-parts.js";
import { NativeText } from "./native-text.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { MARK_SIZE, ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { MONOSPACE_FONT, ROLE_SIZE } from "./tokens/type.js";

const STATUS_TONE_OF = {
  [CHANGED_FILE_STATUS.ADDED]: STATUS_TONE.COMPLETE,
  [CHANGED_FILE_STATUS.MODIFIED]: STATUS_TONE.WORKING,
  [CHANGED_FILE_STATUS.DELETED]: STATUS_TONE.DANGER,
  [CHANGED_FILE_STATUS.RENAMED]: STATUS_TONE.MERGED,
} as const satisfies Record<ChangedFileStatus, StatusTone>;

function countsHeard(file: AgentChangedFile): string {
  return `${file.additions} added, ${file.deletions} removed`;
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  letter: { fontFamily: MONOSPACE_FONT },
});

export function ChangedFileRow({
  file,
  viewed = false,
}: {
  readonly file: AgentChangedFile;
  readonly viewed?: boolean | undefined;
}) {
  const colors = useColors();
  const leadWidth = useScaledSize(MARK_SIZE.LEAD);
  const dot = useScaledSize(MARK_SIZE.UNREAD);
  const typeSize = useScaledSize(MARK_SIZE.GLYPH);
  const { folder, name } = folderAndName(file.path);

  const count = (amount: number, sign: string, ink: string) =>
    amount === 0 ? null : (
      <RowWords size={ROLE_SIZE.TIME} ink={ink} lines={1} figures>
        {lineCount(sign, amount)}
      </RowWords>
    );

  return (
    <NativeRowFrame
      id={file.path}
      heard={{
        label: name,
        value: [folder, STATUS_WORDS[file.status], countsHeard(file), viewed && "Viewed"],
      }}
      row={
        <View style={{ gap: SPACE_OFF_GRID.S0_5 }}>
          <NativeRowHead
            unread={false}
            faded={viewed}
            lead={
              <RowWords
                weight="600"
                ink={toneColor(colors, STATUS_TONE_OF[file.status])}
                style={styles.letter}
              >
                {STATUS_LETTER[file.status]}
              </RowWords>
            }
            beside={
              <Image
                source={{ uri: fileTypeAsset(file.path) }}
                resizeMode="contain"
                style={{ width: typeSize, height: typeSize }}
                accessibilityElementsHidden
              />
            }
            title={name}
            ink={viewed ? colors.TEXT_MUTED : colors.TEXT_BODY}
            end={
              <View style={styles.line}>
                {viewed ? <NativeToneGlyph glyph={GLYPH.CHECK} tone={STATUS_TONE.NEUTRAL} /> : null}
                {count(file.additions, LINE_SIGN.ADDED, lineCountInk(colors, CHANGES_COUNT.ADDED))}
                {count(
                  file.deletions,
                  LINE_SIGN.REMOVED,
                  lineCountInk(colors, CHANGES_COUNT.REMOVED),
                )}
              </View>
            }
          />
          {folder === "" ? null : (
            <NativeText
              numberOfLines={1}
              ellipsizeMode="head"
              style={{
                paddingLeft:
                  dot +
                  ROW_INSET.GUTTER +
                  leadWidth +
                  typeSize +
                  SPACE_OFF_GRID.S2_5 +
                  SPACE_OFF_GRID.S2_5,
                fontSize: ROLE_SIZE.TIME,
                color: colors.TEXT_MUTED,
              }}
            >
              {folder}
            </NativeText>
          )}
        </View>
      }
    />
  );
}
