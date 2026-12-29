import {
  HStack,
  Image,
  ProgressView,
  Spacer,
  Button as SwiftUIButton,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  animation,
  buttonStyle,
  contentTransition,
  controlSize,
  fixedSize,
  foregroundStyle,
  frame,
  lineLimit,
  type ModifierConfig,
  monospacedDigit,
  opacity,
  padding,
  symbolEffect,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { CALL_CONTROL_LABEL, CALL_LINE, type CallLine } from "@repo/features/voice-call-words";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReduceMotion, useScaledSize, useSizeScale, useTextScale } from "./accessibility.js";
import { CALL_DOCK_EDGE, type CallDockLayout, callDockLayout } from "./call-dock-model.js";
import { roundFrame, roundMark, SubtleRoundButton } from "./composer.js";
import { DOCK_SPRING } from "./dock-spring.js";
import { font } from "./font.js";
import { BAR_GLASS, BAR_MARGIN } from "./glass-bar.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { replayPrivate } from "./interactions.js";
import { AgentTile } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { BAR_LINE_HEIGHT, GLYPH_GAP, MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export interface DockedCall {
  readonly agentName: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
  readonly line: CallLine;
  readonly startedAt: number | undefined;
  readonly microphoneMuted: boolean;
  readonly speakerMuted: boolean;
  readonly onMicrophone: () => void;
  readonly onSpeaker: () => void;
  readonly onType: () => void;
  readonly onOpen: () => void;
  readonly onEnd: () => void;
}

const OPEN_HINT = "Opens the agent on the call";

const FILL_WIDTH = frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" });

const NAME_GOES = Animation.easeOut({ duration: 0.08 });

const NAME_COMES = Animation.easeIn({ duration: 0.16 }).delay(0.2);

const styles = StyleSheet.create({
  host: { width: "100%" },
});

const LINE_ORDER = Object.values(CALL_LINE);

const LINE_GLYPH = {
  [CALL_LINE.LIVE]: GLYPH.TALK,
  [CALL_LINE.MUTED]: GLYPH.MICROPHONE_MUTED,
} as const;

function CallLineMark({ kind }: Pick<CallLine, "kind">) {
  const colors = useColors();
  const still = useReduceMotion();
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  if (kind === CALL_LINE.CONNECTING || kind === CALL_LINE.ENDING)
    return <ProgressView modifiers={[controlSize("mini"), tint(colors.TEXT_MUTED)]} />;

  const live = kind === CALL_LINE.LIVE;

  return (
    <Image
      key={kind}
      {...glyphImage(LINE_GLYPH[kind])}
      size={size}
      color={live ? colors.WORKING : colors.TEXT_MUTED}
      modifiers={live && !still ? [symbolEffect({ effect: "pulse" })] : []}
    />
  );
}

function CallStatus({
  line,
  seated,
  layout,
}: {
  readonly line: CallLine;
  readonly seated: boolean;
  readonly layout: CallDockLayout;
}) {
  const colors = useColors();
  const round = useScaledSize(MARK_SIZE.ROUND_BUTTON);

  return (
    <HStack
      spacing={GLYPH_GAP.REGULAR}
      modifiers={[
        frame({ height: layout.line }),
        replayPrivate(),
        accessibilityHidden(!seated),
        padding({
          top: layout.lineTop,
          leading: seated ? 0 : round + GLYPH_GAP.ROW,
          trailing: layout.stacked ? 0 : round + round + SPACE.S6,
        }),
      ]}
    >
      <CallLineMark kind={line.kind} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          foregroundStyle(line.kind === CALL_LINE.LIVE ? colors.WORKING : colors.TEXT_MUTED),
          lineLimit(1),
          contentTransition("opacity"),
        ]}
      >
        {line.words}
      </Text>
    </HStack>
  );
}

function CallName({
  name,
  seated,
  floating,
}: {
  readonly name: string;
  readonly seated: boolean;
  readonly floating: CallDockLayout;
}) {
  const colors = useColors();
  const still = useReduceMotion();
  const round = useScaledSize(MARK_SIZE.ROUND_BUTTON);

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "medium" }),
        foregroundStyle(colors.TEXT),
        lineLimit(1),
        frame({ height: floating.name }),
        replayPrivate(),
        accessibilityHidden(true),
        padding({
          top: floating.lineTop - floating.name,
          leading: round + GLYPH_GAP.ROW,
          trailing: round + round + SPACE.S6,
        }),
        opacity(seated ? 0 : 1),
        ...(still ? [] : [animation(seated ? NAME_GOES : NAME_COMES, seated)]),
      ]}
    >
      {name}
    </Text>
  );
}

function CallLength({ startedAt }: { readonly startedAt: number }) {
  const colors = useColors();

  return (
    <Text
      date={new Date(startedAt)}
      dateStyle="timer"
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE }),
        monospacedDigit(),
        foregroundStyle(colors.TEXT_MUTED),
        fixedSize(),
      ]}
    />
  );
}

function EndCall({ onPress }: { readonly onPress: () => void }) {
  const colors = useColors();
  const round = useScaledSize(MARK_SIZE.ROUND_BUTTON);
  const size = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        buttonStyle("borderedProminent"),
        SwiftModifiers.buttonBorderShape("circle"),
        tint(colors.DANGER_FILL),
        ...roundFrame(round),
        accessibilityLabel(CALL_CONTROL_LABEL.END_CALL),
        accessibilityIdentifier("call-end"),
      ]}
    >
      <Image {...glyphImage(GLYPH.END_CALL)} size={size} modifiers={roundMark(round)} />
    </SwiftUIButton>
  );
}

function CallWho({ call, seated }: { readonly call: DockedCall; readonly seated: boolean }) {
  const seat = useScaledSize(MARK_SIZE.ROUND_BUTTON);

  return (
    <SwiftUIButton
      onPress={call.onOpen}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(call.agentName),
        accessibilityValue(call.line.words),
        accessibilityHint(OPEN_HINT),
        accessibilityIdentifier("call-open"),
        replayPrivate(),
      ]}
    >
      <HStack
        spacing={GLYPH_GAP.ROW}
        modifiers={[
          frame({ minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <AgentTile harness={call.harness} face={call.face} size={seat} />
        {seated ? null : <Spacer />}
      </HStack>
    </SwiftUIButton>
  );
}

export function CallDock({
  call,
  seated,
  leaving,
}: {
  readonly call: DockedCall;
  readonly seated: boolean;
  readonly leaving: boolean;
}) {
  const fontScale = useTextScale();
  const markScale = useSizeScale();
  const still = useReduceMotion();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const [entered, setEntered] = useState(false);
  const drawn = entered && !leaving;
  const layout = callDockLayout(seated, { fontScale, markScale });

  const motion = (value: number | boolean): ModifierConfig[] =>
    still ? [] : [animation(DOCK_SPRING, value)];

  const type = seated ? (
    <SubtleRoundButton
      key="type"
      glyph={GLYPH.KEYBOARD}
      glyphSize={glyph}
      label={CALL_CONTROL_LABEL.TYPE}
      testId="call-type"
      onPress={call.onType}
    />
  ) : null;

  return (
    <View testID="call-dock" onLayout={() => setEntered(true)}>
      <InlineHost matchContents={{ vertical: true }} alignment="bottomLeading" style={styles.host}>
        <ZStack
          alignment="topLeading"
          modifiers={[
            opacity(drawn ? 1 : 0),
            padding({ horizontal: SPACE.S3 }),
            FILL_WIDTH,
            frame({ height: drawn ? layout.height : BAR_LINE_HEIGHT, alignment: "top" }),
            ...BAR_GLASS,
            opacity(leaving ? 0 : 1),
            padding({ horizontal: BAR_MARGIN }),
            ...motion(drawn),
            ...motion(seated),
            ...motion(LINE_ORDER.indexOf(call.line.kind)),
          ]}
        >
          <CallName
            key="name"
            name={call.agentName}
            seated={seated}
            floating={callDockLayout(false, { fontScale, markScale })}
          />
          <CallStatus key="status" line={call.line} seated={seated} layout={layout} />
          {layout.stacked ? (
            <HStack
              key="who"
              spacing={0}
              modifiers={[frame({ height: layout.press }), padding({ top: layout.whoTop })]}
            >
              <CallWho call={call} seated={seated} />
              {type}
              <Spacer />
              {call.startedAt === undefined ? null : <CallLength startedAt={call.startedAt} />}
            </HStack>
          ) : null}
          {seated && !layout.stacked && call.startedAt !== undefined ? (
            <HStack
              key="length"
              modifiers={[frame({ height: layout.line }), padding({ top: layout.lineTop })]}
            >
              <Spacer />
              <CallLength startedAt={call.startedAt} />
            </HStack>
          ) : null}
          <HStack
            key="controls"
            spacing={0}
            modifiers={[
              padding({ vertical: CALL_DOCK_EDGE }),
              frame({ height: layout.height, alignment: "bottom" }),
            ]}
          >
            {layout.stacked ? null : <CallWho call={call} seated={seated} />}
            {layout.stacked ? null : type}
            <Spacer key="space" />
            {seated ? (
              <SubtleRoundButton
                key="speaker"
                glyph={call.speakerMuted ? GLYPH.SPEAKER_MUTED : GLYPH.SPEAKER}
                glyphSize={glyph}
                label={
                  call.speakerMuted
                    ? CALL_CONTROL_LABEL.UNMUTE_SPEAKER
                    : CALL_CONTROL_LABEL.MUTE_SPEAKER
                }
                testId="call-speaker"
                onPress={call.onSpeaker}
              />
            ) : null}
            <SubtleRoundButton
              key="microphone"
              glyph={call.microphoneMuted ? GLYPH.MICROPHONE_MUTED : GLYPH.MICROPHONE}
              glyphSize={glyph}
              label={
                call.microphoneMuted
                  ? CALL_CONTROL_LABEL.UNMUTE_MICROPHONE
                  : CALL_CONTROL_LABEL.MUTE_MICROPHONE
              }
              testId="call-microphone"
              onPress={call.onMicrophone}
            />
            <EndCall key="end" onPress={call.onEnd} />
          </HStack>
        </ZStack>
      </InlineHost>
    </View>
  );
}
