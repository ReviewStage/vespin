import { RECOMMENDED } from "@repo/features/inbox-list-model";
import { useLayoutEffect, useRef, useState } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { useBoldText, useTextScale } from "./accessibility.js";
import { ASK_ACTS_LAYOUT, askActsLayout } from "./ask-acts-fit-model.js";
import { NativeRecommendedTag, RECOMMENDED_TAG_LOOK } from "./ask-recommended-tag.js";
import { NativeText as Text } from "./native-text.js";
import type { ChipOption } from "./option-chips.js";
import { Press } from "./press.js";
import { useSteppedBack } from "./stepped-back.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, GLYPH_GAP, LAYOUT_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  line: { flexDirection: "row", gap: SPACE.S2 },
  rows: { gap: SPACE.S2 },
  inLine: { flexShrink: 0 },
  press: { minHeight: PRESS_SIZE, justifyContent: "center" },
  face: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.ROW,
    minHeight: LAYOUT_SIZE.OUTLINED_BUTTON.HEIGHT,
    paddingHorizontal: SPACE.S3,
    borderWidth: CARD_SIZE.EDGE,
    borderRadius: LAYOUT_SIZE.OUTLINED_BUTTON.RADIUS,
  },
  rowFace: {
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignContent: "center",
    rowGap: SPACE.S1,
    minHeight: PRESS_SIZE,
    paddingVertical: SPACE.S3,
  },
  label: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "600" },
});

function ChoiceButton({
  option,
  stacked,
}: {
  readonly option: ChipOption;
  readonly stacked: boolean;
}) {
  const colors = useColors();
  const stepped = useSteppedBack();
  const picked = option.picked === true;
  const ink = stepped ? colors.TEXT_MUTED : colors.TEXT;
  const edge = stepped ? colors.CHIP_EDGE : colors.CHIP_EDGE_STRONG;

  const face = (
    <View
      style={[
        styles.face,
        stacked ? styles.rowFace : undefined,
        {
          backgroundColor: picked ? colors.ACCENT_WASH : colors.SURFACE,
          borderColor: picked ? colors.ACCENT : edge,
        },
      ]}
    >
      <Text style={[styles.label, { color: picked ? colors.ACCENT_TEXT : ink }]}>
        {option.label}
      </Text>
      {option.recommended ? <NativeRecommendedTag look={RECOMMENDED_TAG_LOOK.BUTTON} /> : null}
    </View>
  );

  const heard = {
    accessibilityLabel: option.label,
    accessibilityValue: option.recommended ? { text: RECOMMENDED } : undefined,
    accessibilityState: { selected: picked },
  };

  return option.onPress === undefined ? (
    <View accessible {...heard}>
      {face}
    </View>
  ) : (
    <Press onPress={option.onPress} accessibilityRole="button" {...heard} style={styles.press}>
      {face}
    </Press>
  );
}

function ButtonsThatFit({ options }: { readonly options: readonly ChipOption[] }) {
  const last = useRef<HostInstance>(null);
  const box = useRef<HostInstance>(null);
  const [line, setLine] = useState<number | undefined>(undefined);
  const [room, setRoom] = useState<number | undefined>(undefined);

  const stacked =
    line !== undefined &&
    room !== undefined &&
    askActsLayout({ line, room }) === ASK_ACTS_LAYOUT.ROWS;

  useLayoutEffect(() => {
    last.current?.measure((x, _y, width) => setLine(x + width));
    box.current?.measure((_x, _y, width) => setRoom(width));
  }, []);

  return (
    <View
      ref={box}
      style={stacked ? styles.rows : styles.line}
      onLayout={(event) => setRoom(event.nativeEvent.layout.width)}
    >
      {options.map((option, index) => (
        <View
          key={option.label}
          ref={index === options.length - 1 ? last : undefined}
          style={stacked ? undefined : styles.inLine}
        >
          <ChoiceButton option={option} stacked={stacked} />
        </View>
      ))}
    </View>
  );
}

export function ChoiceButtons({ options }: { readonly options: readonly ChipOption[] }) {
  const scale = useTextScale();
  const bold = useBoldText();
  const labels = options.map(({ label, recommended }) => [label, recommended]);

  return <ButtonsThatFit key={JSON.stringify([scale, bold, labels])} options={options} />;
}
