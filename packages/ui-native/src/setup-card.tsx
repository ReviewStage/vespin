import type { IntegrationProvider } from "@repo/features/integration-wire";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { SETUP_CARD_WORDS } from "@repo/features/setup-card-model";
import { type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react";
import { type HostInstance, Image, StyleSheet, Text as SystemText, View } from "react-native";
import { useAccessibilitySize, useBoldText, useScaledSize, useTextScale } from "./accessibility.js";
import { ASK_ACTS_LAYOUT, askActsLayout, roomMoved } from "./ask-acts-fit-model.js";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { useCardStyle } from "./card.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { INTEGRATION_MARK_ASSET, INTEGRATION_MARK_TEMPLATE } from "./integration-marks.js";
import { NativeManagerFace } from "./message-row.js";
import { NativeAskNote } from "./native-ask-note.js";
import { NativeButton, type NativeButtonLook } from "./native-button.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, MARK_SIZE, PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const SETUP_CARD_ID = "setup-card";

const SETUP_PRESS = {
  SETTINGS: { label: SETUP_CARD_WORDS.SETTINGS, testId: "setup-settings" },
  DISMISS: { label: SETUP_CARD_WORDS.NOT_NOW, testId: "setup-dismiss" },
} as const;

const TITLE_LINES = { STANDARD: 2, ACCESSIBILITY: 4 } as const;

const styles = StyleSheet.create({
  inside: { margin: -CARD_SIZE.EDGE, padding: CARD_SIZE.PADDING, gap: CARD_SIZE.GAP },
  stacked: { alignItems: "stretch", gap: SPACE.S2 },
  body: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S2_5 },
  natural: { flexShrink: 0 },
  wrapping: { flexShrink: 1 },
  words: { alignItems: "flex-start", gap: SPACE.S1 },
  room: { minWidth: SPACE.S2 },
  filling: { flexGrow: 1 },
  title: { fontSize: ROLE_SIZE.ROW_TITLE },
  boldTitle: { fontWeight: "600" },
  line: { fontSize: ROLE_SIZE.ROW_LINE },
  presses: { flexDirection: "row", alignItems: "center", flexShrink: 0, gap: SPACE.S1 },
  wrapped: { flexWrap: "wrap", rowGap: SPACE.S2 },
  glyphPress: {
    minWidth: PRESS_SIZE,
    minHeight: PRESS_SIZE,
    alignItems: "flex-end",
    justifyContent: "center",
  },
});

export type SetupCardMark =
  | {
      readonly provider: IntegrationProvider;
      readonly glyph?: undefined;
      readonly face?: undefined;
    }
  | { readonly glyph: Glyph; readonly provider?: undefined; readonly face?: undefined }
  | { readonly face: ManagerFaceValue; readonly provider?: undefined; readonly glyph?: undefined };

export interface SetupCardAct {
  readonly label: string;
  readonly primary?: boolean | undefined;
  readonly quiet?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
}

function SetupLead({ mark }: { readonly mark: SetupCardMark }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.CONNECTION);

  if (mark.face !== undefined) return <NativeManagerFace face={mark.face} size={size} />;

  if (mark.glyph !== undefined)
    return <NativeGlyph glyph={mark.glyph} size={size} color={colors.TEXT_MUTED} />;

  return (
    <Image
      source={{ uri: INTEGRATION_MARK_ASSET[mark.provider] }}
      style={{
        width: size,
        height: size,
        ...(INTEGRATION_MARK_TEMPLATE.has(mark.provider) ? { tintColor: colors.TEXT } : undefined),
      }}
      resizeMode="contain"
      accessibilityElementsHidden
    />
  );
}

function actLook(act: SetupCardAct): NativeButtonLook {
  if (act.primary === true) return BUTTON_LOOK.PROMINENT;

  return act.quiet === true ? BUTTON_LOOK.PLAIN : BUTTON_LOOK.BORDERED;
}

function SetupActButton({ act }: { readonly act: SetupCardAct }) {
  const colors = useColors();

  return (
    <NativeButton
      label={act.label}
      look={actLook(act)}
      accent={{ fill: colors.TEXT, ink: colors.GROUND }}
      size={BUTTON_SIZE.SMALL}
      disabled={act.disabled}
      onPress={act.onPress}
    />
  );
}

function SetupActs({
  act,
  edit,
  wraps = false,
}: {
  readonly act: SetupCardAct;
  readonly edit: SetupCardAct | undefined;
  readonly wraps?: boolean | undefined;
}) {
  return (
    <View style={[styles.presses, wraps ? styles.wrapped : undefined]}>
      <SetupActButton act={act} />
      {edit === undefined ? null : <SetupActButton act={edit} />}
    </View>
  );
}

function GlyphPress({
  glyph,
  label,
  testId,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly testId: string;
  readonly onPress: () => void;
}) {
  const colors = useColors();

  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testId}
      style={styles.glyphPress}
    >
      <NativeGlyph glyph={glyph} size={MARK_SIZE.GLYPH} color={colors.TEXT_MUTED} />
    </Press>
  );
}

type SetupLine = { readonly text: string };

type SetupCardProps = {
  readonly mark: SetupCardMark;
  readonly title: string;
  readonly lines: readonly SetupLine[];
  readonly settled: boolean;
  readonly act?: SetupCardAct | undefined;
  readonly edit?: SetupCardAct | undefined;
  readonly onSettings?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
  readonly note?: string | undefined;
};

function SetupBody({
  mark,
  title,
  lines,
  settled,
  act,
  edit,
  onSettings,
  onDismiss,
  natural = false,
  filling = true,
  end,
}: Omit<SetupCardProps, "note"> & {
  readonly natural?: boolean | undefined;
  readonly filling?: boolean | undefined;
  readonly end?: Ref<HostInstance> | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const bold = useBoldText();
  const shrinks = natural ? styles.natural : styles.wrapping;

  const presses =
    act === undefined && onSettings === undefined && onDismiss === undefined ? null : (
      <View ref={large ? undefined : end} style={styles.presses}>
        {act === undefined ? null : <SetupActs act={act} edit={edit} />}
        {onSettings === undefined ? null : (
          <GlyphPress glyph={GLYPH.SETTINGS} {...SETUP_PRESS.SETTINGS} onPress={onSettings} />
        )}
        {onDismiss === undefined ? null : (
          <GlyphPress glyph={GLYPH.CLOSE} {...SETUP_PRESS.DISMISS} onPress={onDismiss} />
        )}
      </View>
    );

  return (
    <View style={styles.body}>
      <SetupLead mark={mark} />
      <View ref={large ? end : undefined} style={[styles.words, shrinks]}>
        <SystemText
          dynamicTypeRamp="body"
          numberOfLines={large ? TITLE_LINES.ACCESSIBILITY : TITLE_LINES.STANDARD}
          style={[
            styles.title,
            bold ? styles.boldTitle : undefined,
            { color: settled ? colors.TEXT_MUTED : colors.TEXT },
          ]}
        >
          {title}
        </SystemText>
        {lines.map(({ text }) => (
          <Text
            key={text}
            dynamicTypeRamp="subheadline"
            style={[styles.line, { color: colors.TEXT_MUTED }]}
          >
            {text}
          </Text>
        ))}
        {large ? presses : null}
      </View>
      <View style={[styles.room, filling ? styles.filling : undefined]} />
      {large ? null : presses}
    </View>
  );
}

function ActsThatFit({
  act,
  edit,
  ...body
}: Omit<SetupCardProps, "act" | "note"> & { readonly act: SetupCardAct }) {
  const box = useRef<HostInstance>(null);
  const end = useRef<HostInstance>(null);

  const [fit, setFit] = useState<{ readonly line: number; readonly room: number } | undefined>(
    undefined,
  );

  const stacked = fit !== undefined && askActsLayout(fit) === ASK_ACTS_LAYOUT.ROWS;

  useLayoutEffect(() => {
    if (fit !== undefined) return;

    end.current?.measure((x, _y, width) => {
      box.current?.measure((_x, _boxY, room) => setFit({ line: x + width, room }));
    });
  }, [fit]);

  const remeasure = (room: number) => {
    if (fit !== undefined && roomMoved(fit.room, room)) setFit(undefined);
  };

  return (
    <View
      ref={box}
      style={stacked ? styles.stacked : undefined}
      onLayout={(event) => remeasure(event.nativeEvent.layout.width)}
    >
      {stacked ? (
        <>
          <SetupBody {...body} />
          <SetupActs act={act} edit={edit} wraps />
        </>
      ) : (
        <SetupBody {...body} act={act} edit={edit} natural filling={fit !== undefined} end={end} />
      )}
    </View>
  );
}

function SetupContent({ act, ...body }: Omit<SetupCardProps, "note">): ReactNode {
  const scale = useTextScale();
  const bold = useBoldText();

  if (act === undefined) return <SetupBody {...body} />;

  const measured = [
    scale,
    bold,
    body.title,
    body.lines,
    act.label,
    body.edit?.label,
    body.onSettings === undefined,
    body.onDismiss === undefined,
  ];

  return <ActsThatFit key={JSON.stringify(measured)} act={act} {...body} />;
}

export function SetupCard({ note, ...content }: SetupCardProps) {
  const card = useCardStyle();

  return (
    <ReplayPrivate testID={SETUP_CARD_ID} style={card}>
      <View style={styles.inside}>
        <SetupContent {...content} />
        {note === undefined ? null : <NativeAskNote words={note} />}
      </View>
    </ReplayPrivate>
  );
}
