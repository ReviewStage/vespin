import { Button, HStack, Image, TextField, useNativeState } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  autocorrectionDisabled,
  buttonStyle,
  foregroundStyle,
  frame,
  glassEffect,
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
import { noteFieldFocus, useTrackedField } from "./field-focus.js";
import { font } from "./font.js";
import { BAR_GLASS, BAR_MARGIN, useDockColumn } from "./glass-bar.js";
import { type Glyph, glyphImage } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { KeyboardDockHead } from "./keyboard-dock.js";
import { useRowInset } from "./layout-margin.js";
import { AgentTile } from "./marks.js";
import { replayPrivate } from "./replay-private.js";
import { useStackSideInset } from "./stack-side-inset.js";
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

interface RecipientFieldAct {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
}

interface RecipientFieldActs {
  readonly back?: RecipientFieldAct | undefined;
  readonly close?: RecipientFieldAct | undefined;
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
  readonly acts?: RecipientFieldActs | undefined;
}

const ROOM_EDGES = {
  BAR: [],
  TOP: ["top"],
  ROW: ["top", "left", "right"],
} as const;

const styles = StyleSheet.create({
  stands: { alignSelf: "stretch" },
  floats: { position: "absolute", top: 0, left: 0, right: 0 },
});

function RoundAct({ act, side }: { readonly act: RecipientFieldAct; readonly side: number }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.ACTION_GLYPH);

  return (
    <Button
      onPress={act.onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(act.label),
        ...(act.testId === undefined ? [] : [accessibilityIdentifier(act.testId)]),
      ]}
    >
      <Image
        {...glyphImage(act.symbol)}
        size={glyph}
        color={colors.TEXT}
        modifiers={[
          frame({ width: side, height: side }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.circle()),
          // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
          glassEffect({ glass: { variant: "regular", interactive: true }, shape: "circle" }),
        ]}
      />
    </Button>
  );
}

export function RecipientField(props: RecipientFieldProps) {
  const { lead, picked, typed, onTyped, onUnpick, autoFocus, barRoom, onRoom, testId } = props;
  const { acts } = props;
  const colors = useColors();
  const { margin } = useRowInset();
  const column = useDockColumn();
  const sidesInset = useStackSideInset();
  const holding = picked !== undefined;
  const text = useNativeState(holding ? HOLD : typed);
  const holds = useRef(holding);
  const field = useTrackedField();
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });
  const scaledHeight = useScaledSize(LAYOUT_SIZE.RECIPIENT_FIELD.HEIGHT);

  useEffect(() => {
    if (holds.current === holding) return;
    holds.current = holding;
    text.set(holding ? HOLD : "");
  }, [holding, text]);

  const heldPick = useRef(false);

  useEffect(() => {
    if (!holding && heldPick.current) void field.current?.focus();
    heldPick.current = holding;
  }, [holding, field]);

  useEffect(() => {
    if (autoFocus) void field.current?.focus();
  }, [autoFocus, field]);

  const onText = (next: string) => {
    if (!holds.current) onTyped(next);
    else if (next !== "" || !onUnpick()) text.set(HOLD);
    else holds.current = false;
  };

  const edges =
    barRoom !== undefined
      ? ROOM_EDGES.BAR
      : acts === undefined || sidesInset
        ? ROOM_EDGES.TOP
        : ROOM_EDGES.ROW;

  return (
    <KeyboardDockHead
      stands={acts !== undefined}
      style={styles.floats}
      onLayout={(event) => onRoom?.(event.nativeEvent.layout.height)}
    >
      <SafeAreaView
        edges={edges}
        style={[
          acts === undefined ? undefined : column,
          barRoom === undefined ? undefined : { paddingTop: barRoom },
        ]}
      >
        <InlineHost matchContents={{ vertical: true }} style={styles.stands}>
          <HStack
            spacing={SPACE.S2}
            modifiers={[
              padding({
                horizontal: acts === undefined ? margin : BAR_MARGIN,
                top: SPACE_OFF_GRID.S2_5,
                bottom: SPACE.S2,
              }),
            ]}
          >
            {acts?.back === undefined ? null : <RoundAct act={acts.back} side={scaledHeight} />}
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
              ]}
            >
              <Text modifiers={[type, foregroundStyle(colors.TEXT_MUTED)]}>{lead}</Text>
              {picked === undefined ? null : (
                <Chip
                  label={picked.name}
                  mark={
                    <AgentTile face={picked.face} harness={picked.harness} size={MARK_SIZE.LEAD} />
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
            {acts?.close === undefined ? null : <RoundAct act={acts.close} side={scaledHeight} />}
          </HStack>
        </InlineHost>
      </SafeAreaView>
    </KeyboardDockHead>
  );
}
