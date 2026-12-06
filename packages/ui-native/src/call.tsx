import { Host, HStack, Image, Spacer, Button as SwiftUIButton, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHint,
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { CALL_CONTROL_LABEL } from "@repo/features/voice-call-words";
import { StyleSheet } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { AgentTile } from "./marks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export const COMPOSER_CALL = {
  TALK: "talk",
  ON_CALL: "on-call",
} as const;

export interface CallPresses {
  readonly microphoneMuted: boolean;
  readonly speakerMuted: boolean;
  readonly onMicrophone: () => void;
  readonly onSpeaker: () => void;
  readonly onEnd: () => void;
}

export type ComposerCall =
  | { readonly kind: typeof COMPOSER_CALL.TALK; readonly onTalk: () => void }
  | { readonly kind: typeof COMPOSER_CALL.ON_CALL; readonly presses: CallPresses };

export interface StandingCallCard {
  readonly agentName: string;
  readonly harness: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly taskName: string | undefined;
  readonly line: string | undefined;
  readonly presses: CallPresses;
}

const TILE_SIZE = { FULL: MARK_SIZE.AVATAR, INLINE: MARK_SIZE.LEAD } as const;

const OPEN_HINT = "Opens the agent on the call";

const styles = StyleSheet.create({
  accessory: { flex: 1 },
});

const PRESS_FRAME = [
  frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
];

function CallGlyphPress({
  glyph,
  label,
  danger = false,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly danger?: boolean | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.ACTION_GLYPH);

  return (
    <SwiftUIButton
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

function CallPressRow({
  presses,
  speaker = true,
}: {
  readonly presses: CallPresses;
  readonly speaker?: boolean | undefined;
}) {
  return (
    <>
      {speaker ? (
        <CallGlyphPress
          glyph={presses.speakerMuted ? GLYPH.SPEAKER_MUTED : GLYPH.SPEAKER}
          label={
            presses.speakerMuted
              ? CALL_CONTROL_LABEL.UNMUTE_SPEAKER
              : CALL_CONTROL_LABEL.MUTE_SPEAKER
          }
          onPress={presses.onSpeaker}
        />
      ) : null}
      <CallGlyphPress
        glyph={presses.microphoneMuted ? GLYPH.MICROPHONE_MUTED : GLYPH.MICROPHONE}
        label={
          presses.microphoneMuted
            ? CALL_CONTROL_LABEL.UNMUTE_MICROPHONE
            : CALL_CONTROL_LABEL.MUTE_MICROPHONE
        }
        onPress={presses.onMicrophone}
      />
      <CallGlyphPress
        glyph={GLYPH.END_CALL}
        label={CALL_CONTROL_LABEL.END_CALL}
        danger
        onPress={presses.onEnd}
      />
    </>
  );
}

export function ComposerCallPresses({ presses }: { readonly presses: CallPresses }) {
  return <CallPressRow presses={presses} />;
}

export function CallCardRow({
  call,
  inline = false,
  onOpen,
}: {
  readonly call: StandingCallCard;
  readonly inline?: boolean | undefined;
  readonly onOpen: () => void;
}) {
  const colors = useColors();
  const second = call.line ?? call.taskName;

  return (
    <HStack spacing={SPACE.S1}>
      <SwiftUIButton
        onPress={onOpen}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(call.agentName),
          accessibilityHint(OPEN_HINT),
        ]}
      >
        <HStack
          spacing={GLYPH_GAP.ROW}
          modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
        >
          <AgentTile
            harness={call.harness}
            face={call.face}
            size={inline ? TILE_SIZE.INLINE : TILE_SIZE.FULL}
          />
          <VStack alignment="leading" spacing={0}>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "medium" }),
                foregroundStyle(colors.TEXT),
                lineLimit(1),
              ]}
            >
              {call.agentName}
            </Text>
            {inline || second === undefined ? null : (
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                  lineLimit(1),
                ]}
              >
                {second}
              </Text>
            )}
          </VStack>
          <Spacer />
        </HStack>
      </SwiftUIButton>
      <CallPressRow presses={call.presses} speaker={!inline} />
    </HStack>
  );
}

export function CallAccessory({
  call,
  inline,
  onOpen,
}: {
  readonly call: StandingCallCard;
  readonly inline: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <Host style={styles.accessory} alignment="leading">
      <VStack modifiers={[padding({ leading: SPACE_OFF_GRID.S2_5 })]}>
        <CallCardRow call={call} inline={inline} onOpen={onOpen} />
      </VStack>
    </Host>
  );
}
