import { BottomSheet, Group, Host, HStack, VStack } from "@expo/ui/swift-ui";
import {
  foregroundStyle,
  frame,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
} from "@expo/ui/swift-ui/modifiers";
import type { MessageReactor } from "@repo/features/message-reactions";
import { providerOf } from "@repo/features/model-label";
import { useState } from "react";
import { useReduceTransparency } from "./accessibility.js";
import { font } from "./font.js";
import { AgentTile } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const SHEET_FRACTION = 0.25;

export interface ReactionSheetLook {
  readonly who: string;
  readonly what: string;
  readonly reactors?: readonly MessageReactor[] | undefined;
}

interface ReactionSheetProps {
  readonly look: ReactionSheetLook | undefined;
  readonly onDismiss: () => void;
}

export function ReactionSheet(props: ReactionSheetProps) {
  const presented = props.look !== undefined;
  const [mounted, setMounted] = useState(presented);

  if (presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return <ReactionSheetBody {...props} />;
}

function ReactionSheetBody({ look, onDismiss }: ReactionSheetProps) {
  const colors = useColors();
  const solid = useReduceTransparency();
  const [shown, setShown] = useState(look);

  if (look !== undefined && look !== shown) setShown(look);
  const lead = [font({ textStyle: TYPE_ROLE.ROW_LEAD }), foregroundStyle(colors.TEXT)];

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={look !== undefined}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents([{ fraction: SHEET_FRACTION }, "medium"]),
            presentationDragIndicator("visible"),
            ...(solid ? [presentationBackground(colors.RAISED)] : []),
          ]}
        >
          <Scroll bar={SCROLL_BAR.APART}>
            <VStack
              alignment="leading"
              spacing={SPACE.S1}
              modifiers={[
                padding({
                  horizontal: SPACE.S5,
                  top: SPACE_OFF_GRID.S7_5,
                  bottom: SPACE_OFF_GRID.S2_5,
                }),
                frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "topLeading" }),
              ]}
            >
              {shown?.reactors === undefined ? (
                <Text modifiers={lead}>{shown?.who ?? ""}</Text>
              ) : (
                shown.reactors.map(({ agentId, name, model, face }) => (
                  <HStack key={agentId} spacing={SPACE.S2}>
                    <AgentTile
                      harness={model === undefined ? undefined : providerOf(model)}
                      face={face}
                      size={MARK_SIZE.WRITER}
                    />
                    <Text modifiers={lead}>{name}</Text>
                  </HStack>
                ))
              )}
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {shown?.what ?? ""}
              </Text>
            </VStack>
          </Scroll>
        </Group>
      </BottomSheet>
    </Host>
  );
}
