import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { sinceHeard } from "@repo/features/time-format";
import { StyleSheet, View } from "react-native";
import { useScaledSize, useVoiceOver } from "./accessibility.js";
import { KIND_BADGE_HEARD, type KindBadgeKind } from "./kind-badge.js";
import { useAgeWhile } from "./minute.js";
import { NativeRowFrame } from "./native-row-frame.js";
import { NativeRowHead, NativeTitleWords } from "./native-row-head.js";
import { NativeRowTime } from "./native-row-marks.js";
import { NativeAgentTile } from "./native-row-parts.js";
import { ROW_HEAD_LOOK, ROW_TEST_ID, useRowLines } from "./row-look.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, LEAD_COLUMN } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const LOOK = ROW_HEAD_LOOK.RECIPIENT;

export interface RecipientRowProps {
  readonly id: string;
  readonly kind: KindBadgeKind;
  readonly name: string;
  readonly detail?: string | undefined;
  readonly face?: ManagerFace | undefined;
  readonly harness?: ModelProvider | undefined;
  readonly at: number;
}

const styles = StyleSheet.create({
  row: { justifyContent: "center" },
  words: { flexShrink: 1 },
});

export function RecipientRow({ id, kind, name, detail, face, harness, at }: RecipientRowProps) {
  const colors = useColors();
  const lines = useRowLines();
  const height = useScaledSize(LAYOUT_SIZE.RECIPIENT_ROW.HEIGHT);
  const lead = useScaledSize(LOOK.column.width);
  const now = useAgeWhile(at, useVoiceOver());

  return (
    <NativeRowFrame
      id={id}
      testId={ROW_TEST_ID.TASK}
      vertical={LOOK.vertical}
      indent={LOOK.column.gutter + lead - LEAD_COLUMN.ROW.span}
      dot={false}
      column={LOOK.column}
      rule={LOOK.rule}
      heard={{ label: name, value: [KIND_BADGE_HEARD[kind], detail, sinceHeard(at, now)] }}
      row={
        <View style={[styles.row, { minHeight: height }]}>
          <NativeRowHead
            look={LOOK}
            dot={false}
            unread={false}
            faded={false}
            lead={<NativeAgentTile face={face} harness={harness} size={lead} />}
            title={name}
            ink={colors.TEXT}
            field={
              <View style={styles.words}>
                <NativeTitleWords title={name} ink={colors.TEXT} lines={lines.title} />
                {detail === undefined ? null : (
                  <NativeTitleWords
                    title={detail}
                    ink={colors.TEXT_MUTED}
                    lines={lines.line}
                    size={ROLE_SIZE.ROW_LINE}
                  />
                )}
              </View>
            }
            end={<NativeRowTime at={at} />}
          />
        </View>
      }
    />
  );
}
