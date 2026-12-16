import { Host, HStack, TextField, type TextFieldRef, useNativeState } from "@expo/ui/swift-ui";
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
import { useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip } from "./button.js";
import { forgetField, noteFieldFocus } from "./field-focus.js";
import { font } from "./font.js";
import { BAR_GLASS } from "./glass-bar.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const HOLD = "​";

export interface RecipientFieldProps {
  readonly lead: string;
  readonly picked: string | undefined;
  readonly typed: string;
  readonly onTyped: (typed: string) => void;
  readonly onUnpick: () => void;
  readonly autoFocus: boolean;
  readonly barRoom?: number | undefined;
  readonly testId?: string | undefined;
}

const styles = StyleSheet.create({ stands: { alignSelf: "stretch" } });

export function RecipientField(props: RecipientFieldProps) {
  const { lead, picked, typed, onTyped, onUnpick, autoFocus, barRoom, testId } = props;
  const colors = useColors();
  const held = picked === undefined ? typed : HOLD;
  const text = useNativeState(held);
  const field = useRef<TextFieldRef>(null);
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });

  useEffect(() => {
    const drawn = field.current;

    return () => {
      if (drawn !== null) forgetField(drawn);
    };
  }, []);

  useEffect(() => {
    text.set(held);
  }, [held, text]);

  const onText = (next: string) => {
    if (picked === undefined) onTyped(next);
    else if (next === "") onUnpick();
    else text.set(HOLD);
  };

  return (
    <SafeAreaView
      edges={barRoom === undefined ? ["top"] : []}
      style={[styles.stands, barRoom === undefined ? undefined : { paddingTop: barRoom }]}
    >
      <Host matchContents={{ vertical: true }} style={styles.stands}>
        <HStack
          spacing={SPACE.S2}
          modifiers={[
            padding({ horizontal: SPACE.S4, vertical: SPACE.S2 }),
            frame({
              maxWidth: Number.POSITIVE_INFINITY,
              minHeight: LAYOUT_SIZE.CHIP_ROW.HEIGHT,
              alignment: "leading",
            }),
            ...BAR_GLASS,
            padding({ horizontal: SPACE.S4, vertical: SPACE.S2 }),
          ]}
        >
          <Text modifiers={[type, foregroundStyle(colors.TEXT_MUTED)]}>{lead}</Text>
          {picked === undefined ? null : <Chip label={picked} onPress={onUnpick} />}
          <TextField
            ref={field}
            text={text}
            autoFocus={autoFocus}
            onTextChange={onText}
            onFocusChange={(holds) => {
              if (field.current !== null) noteFieldFocus(field.current, holds);
            }}
            modifiers={[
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
      </Host>
    </SafeAreaView>
  );
}
