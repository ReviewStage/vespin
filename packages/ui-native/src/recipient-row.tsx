import { HStack, VStack } from "@expo/ui/swift-ui";
import { foregroundStyle, frame, lineLimit } from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { sinceHeard } from "@repo/features/time-format";
import { useScaledSize, useVoiceOver } from "./accessibility.js";
import { font } from "./font.js";
import { KIND_BADGE_HEARD, type KindBadgeKind } from "./kind-badge.js";
import { RowFrame, RowHead, RowTime, TitleWords } from "./list-row.js";
import { AgentTile } from "./marks.js";
import { useAgeWhile } from "./minute.js";
import { ROW_HEAD_LOOK, ROW_TEST_ID, useRowLines } from "./row-look.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, LEAD_COLUMN } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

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

export function RecipientRow({ id, kind, name, detail, face, harness, at }: RecipientRowProps) {
  const colors = useColors();
  const lines = useRowLines();
  const height = useScaledSize(LAYOUT_SIZE.RECIPIENT_ROW.HEIGHT);
  const lead = useScaledSize(LOOK.column.width);
  const now = useAgeWhile(at, useVoiceOver());

  const row = (
    <HStack modifiers={[frame({ minHeight: height })]}>
      <RowHead
        look={LOOK}
        dot={false}
        unread={false}
        faded={false}
        lead={<AgentTile face={face} harness={harness} size={lead} />}
        title={name}
        ink={colors.TEXT}
        field={
          <VStack alignment="leading" spacing={0}>
            <TitleWords
              title={name}
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "regular" }),
                foregroundStyle(colors.TEXT),
                lineLimit(lines.title),
              ]}
            />
            {detail === undefined ? null : (
              <TitleWords
                title={detail}
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                  lineLimit(lines.line),
                ]}
              />
            )}
          </VStack>
        }
        end={<RowTime at={at} />}
      />
    </HStack>
  );

  return (
    <RowFrame
      id={id}
      testId={ROW_TEST_ID.TASK}
      row={row}
      vertical={LOOK.vertical}
      indent={LOOK.column.gutter + lead - LEAD_COLUMN.ROW.span}
      dot={false}
      column={LOOK.column}
      rule={LOOK.rule}
      heard={{ label: name, value: [KIND_BADGE_HEARD[kind], detail, sinceHeard(at, now)] }}
    />
  );
}
