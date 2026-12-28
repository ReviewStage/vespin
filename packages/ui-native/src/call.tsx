import {
  HStack,
  Image,
  ProgressView,
  Spacer,
  Button as SwiftUIButton,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHint,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  controlSize,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { CALL_CONTROL_LABEL, CALL_LINE, type CallLine } from "@repo/features/voice-call-words";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { replayPrivate } from "./interactions.js";
import { AgentTile } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

interface CallPresses {
  readonly microphoneMuted: boolean;
  readonly speakerMuted: boolean;
  readonly onMicrophone: () => void;
  readonly onSpeaker: () => void;
  readonly onEnd: () => void;
}

export interface StandingCallCard {
  readonly agentName: string;
  readonly harness: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly line: CallLine;
  readonly presses: CallPresses;
}

const OPEN_HINT = "Opens the agent on the call";

const styles = StyleSheet.create({
  bar: { borderBottomWidth: StyleSheet.hairlineWidth },
  host: { width: "100%" },
});

const PRESS_FRAME = [
  frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
];

function CallGlyphPress({
  glyph,
  label,
  testId,
  danger = false,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly testId: string;
  readonly danger?: boolean | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.ACTION_GLYPH);

  return (
    <SwiftUIButton
      testID={testId}
      onPress={onPress}
      modifiers={[buttonStyle("borderless"), accessibilityLabel(label)]}
    >
      <Image
        {...glyphImage(glyph)}
        size={size}
        color={danger ? colors.DANGER_TEXT : colors.TEXT_MUTED}
        modifiers={PRESS_FRAME}
      />
    </SwiftUIButton>
  );
}

function CallControls({ presses }: { readonly presses: CallPresses }) {
  return (
    <>
      <CallGlyphPress
        testId="call-speaker"
        glyph={presses.speakerMuted ? GLYPH.SPEAKER_MUTED : GLYPH.SPEAKER}
        label={
          presses.speakerMuted ? CALL_CONTROL_LABEL.UNMUTE_SPEAKER : CALL_CONTROL_LABEL.MUTE_SPEAKER
        }
        onPress={presses.onSpeaker}
      />
      <CallGlyphPress
        testId="call-microphone"
        glyph={presses.microphoneMuted ? GLYPH.MICROPHONE_MUTED : GLYPH.MICROPHONE}
        label={
          presses.microphoneMuted
            ? CALL_CONTROL_LABEL.UNMUTE_MICROPHONE
            : CALL_CONTROL_LABEL.MUTE_MICROPHONE
        }
        onPress={presses.onMicrophone}
      />
      <CallGlyphPress
        testId="call-end"
        glyph={GLYPH.END_CALL}
        label={CALL_CONTROL_LABEL.END_CALL}
        danger
        onPress={presses.onEnd}
      />
    </>
  );
}

const LINE_GLYPH = {
  [CALL_LINE.LIVE]: GLYPH.TALK,
  [CALL_LINE.MUTED]: GLYPH.MICROPHONE_MUTED,
} as const;

function CallLineMark({ kind }: Pick<CallLine, "kind">) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  if (kind === CALL_LINE.CONNECTING || kind === CALL_LINE.ENDING)
    return <ProgressView modifiers={[controlSize("mini"), tint(colors.TEXT_MUTED)]} />;

  return (
    <Image
      {...glyphImage(LINE_GLYPH[kind])}
      size={size}
      color={kind === CALL_LINE.LIVE ? colors.WORKING : colors.TEXT_MUTED}
    />
  );
}

function CallOpen({
  call,
  onOpen,
}: {
  readonly call: StandingCallCard;
  readonly onOpen: () => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const lines = large ? [] : [lineLimit(1)];

  return (
    <SwiftUIButton
      onPress={onOpen}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(call.agentName),
        accessibilityValue(call.line.words),
        accessibilityHint(OPEN_HINT),
      ]}
    >
      <HStack
        spacing={GLYPH_GAP.ROW}
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        <AgentTile harness={call.harness} face={call.face} size={MARK_SIZE.AVATAR} />
        <VStack alignment="leading" spacing={0} modifiers={[replayPrivate()]}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "medium" }),
              foregroundStyle(colors.TEXT),
              ...lines,
            ]}
          >
            {call.agentName}
          </Text>
          <HStack spacing={GLYPH_GAP.REGULAR}>
            <CallLineMark kind={call.line.kind} />
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(
                  call.line.kind === CALL_LINE.LIVE ? colors.WORKING : colors.TEXT_MUTED,
                ),
                ...lines,
              ]}
            >
              {call.line.words}
            </Text>
          </HStack>
        </VStack>
        <Spacer />
      </HStack>
    </SwiftUIButton>
  );
}

export function CallBar({
  call,
  onOpen,
}: {
  readonly call: StandingCallCard;
  readonly onOpen: () => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const { top, left, right } = useSafeAreaInsets();
  const open = <CallOpen call={call} onOpen={onOpen} />;
  const controls = <CallControls presses={call.presses} />;

  return (
    <View
      testID="call-bar"
      style={[
        styles.bar,
        {
          paddingTop: top,
          paddingLeft: left,
          paddingRight: right,
          backgroundColor: colors.GROUND,
          borderBottomColor: colors.CHIP_EDGE,
        },
      ]}
    >
      <InlineHost matchContents={{ vertical: true }} style={styles.host}>
        <VStack
          alignment="leading"
          spacing={0}
          modifiers={[
            padding({ leading: SPACE.S4, trailing: SPACE.S2, vertical: SPACE.S1 }),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ]}
        >
          {large ? (
            <>
              {open}
              <HStack spacing={SPACE.S1}>{controls}</HStack>
            </>
          ) : (
            <HStack spacing={SPACE.S1}>
              {open}
              {controls}
            </HStack>
          )}
        </VStack>
      </InlineHost>
    </View>
  );
}
