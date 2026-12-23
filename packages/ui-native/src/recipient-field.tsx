import { HStack, TextField, type TextFieldRef, useNativeState } from "@expo/ui/swift-ui";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  autocorrectionDisabled,
  foregroundStyle,
  frame,
  layoutPriority,
  padding,
  textFieldStyle,
  textInputAutocapitalization,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useScaledSize } from "./accessibility.js";
import { Chip } from "./button.js";
import { forgetField, noteFieldFocus } from "./field-focus.js";
import { font } from "./font.js";
import { BAR_GLASS } from "./glass-bar.js";
import { InlineHost } from "./inline-host.js";
import { useRowInset } from "./layout-margin.js";
import { AGENT_TILE_LOOK } from "./mark-look.js";
import { AgentTile } from "./marks.js";
import { replayPrivate } from "./replay-private.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const HOLD = "​";

interface RecipientFieldPick {
  readonly name: string;
  readonly face?: ManagerFace | undefined;
  readonly harness?: ModelProvider | undefined;
}

export interface RecipientFieldProps {
  readonly lead: string;
  readonly picked: RecipientFieldPick | undefined;
  readonly typed: string;
  readonly onTyped: (typed: string) => void;
  readonly onUnpick: () => boolean;
  readonly autoFocus: boolean;
  readonly barRoom?: number | undefined;
  readonly onRoom?: ((room: number) => void) | undefined;
  readonly testId?: string | undefined;
}

const styles = StyleSheet.create({
  stands: { alignSelf: "stretch" },
  floats: { position: "absolute", top: 0, left: 0, right: 0 },
});

export function RecipientField(props: RecipientFieldProps) {
  const { lead, picked, typed, onTyped, onUnpick, autoFocus, barRoom, onRoom, testId } = props;
  const colors = useColors();
  const { margin } = useRowInset();
  const holding = picked !== undefined;
  const text = useNativeState(holding ? HOLD : typed);
  const holds = useRef(holding);
  const field = useRef<TextFieldRef>(null);
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });
  const scaledHeight = useScaledSize(LAYOUT_SIZE.RECIPIENT_FIELD.HEIGHT);

  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  useEffect(() => {
    if (holds.current === holding) return;
    holds.current = holding;
    text.set(holding ? HOLD : "");
  }, [holding, text]);

  const pickedName = picked?.name;
  const heldPick = useRef(false);

  useEffect(() => {
    if (pickedName !== undefined) void field.current?.blur();
    else if (heldPick.current) void field.current?.focus();
    heldPick.current = pickedName !== undefined;
  }, [pickedName]);

  useEffect(() => {
    if (autoFocus) void field.current?.focus();
  }, [autoFocus]);

  const onText = (next: string) => {
    if (!holds.current) onTyped(next);
    else if (next !== "" || !onUnpick()) text.set(HOLD);
    else holds.current = false;
  };

  return (
    <SafeAreaView
      edges={barRoom === undefined ? ["top"] : []}
      style={[styles.floats, barRoom === undefined ? undefined : { paddingTop: barRoom }]}
      onLayout={(event) => onRoom?.(event.nativeEvent.layout.height)}
    >
      <InlineHost matchContents={{ vertical: true }} style={styles.stands}>
        <HStack
          spacing={SPACE.S2}
          modifiers={[
            padding({ horizontal: SPACE_OFF_GRID.S3_5, vertical: SPACE.S1 }),
            frame({
              maxWidth: Number.POSITIVE_INFINITY,
              minHeight: scaledHeight,
              alignment: "leading",
            }),
            ...BAR_GLASS,
            padding({ horizontal: margin, top: SPACE_OFF_GRID.S2_5, bottom: SPACE.S2 }),
          ]}
        >
          <Text modifiers={[type, foregroundStyle(colors.TEXT_MUTED)]}>{lead}</Text>
          {picked === undefined ? null : (
            <Chip
              label={picked.name}
              mark={
                <AgentTile
                  face={picked.face}
                  harness={picked.harness}
                  size={MARK_SIZE.LEAD}
                  look={AGENT_TILE_LOOK.BARE}
                />
              }
              onPress={onUnpick}
            />
          )}
          <TextField
            ref={field}
            text={text}
            autoFocus={autoFocus}
            onTextChange={onText}
            onFocusChange={(holds) => {
              if (field.current !== null) noteFieldFocus(field.current, holds);
            }}
            modifiers={[
              replayPrivate(),
              type,
              layoutPriority(-1),
              textFieldStyle("plain"),
              autocorrectionDisabled(),
              textInputAutocapitalization("never"),
              accessibilityLabel(lead),
              ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
            ]}
          />
        </HStack>
      </InlineHost>
    </SafeAreaView>
  );
}
