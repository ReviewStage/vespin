import { HStack, Image, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  foregroundStyle,
  frame,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import {
  ALWAYS_ALLOW_COMMAND_WORDS,
  APPROVAL_PRESS_WORDS,
  DENY_WHY_WORDS,
} from "@repo/features/agent-approval-model";
import { APPROVAL_ANSWER } from "@repo/features/agent-approval-wire";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useAnnounced, useScaledSize } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { font } from "./font.js";
import { GLYPH, glyphImage, glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { NativeButton } from "./native-button.js";
import { NativeText } from "./native-text.js";
import { askForWords, WORDS_KIND } from "./system-asks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { MONOSPACE_FONT, ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

const styles = StyleSheet.create({
  body: { gap: SPACE.S2 },
  line: { fontSize: ROLE_SIZE.ROW_LINE },
  asks: { fontWeight: "500" },
  command: { fontFamily: MONOSPACE_FONT },
  presses: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.S2 },
  stackedPresses: { alignItems: "flex-start", gap: SPACE.S2 },
  note: { flexDirection: "row", alignItems: "flex-start", gap: GLYPH_GAP.COMPACT },
  noteWords: { flexShrink: 1 },
});

export const HELD_ANSWER = {
  ALLOW: APPROVAL_ANSWER.ALLOW,
  ALLOW_FOR_AGENT: APPROVAL_ANSWER.ALLOW_FOR_AGENT,
  DENY: APPROVAL_ANSWER.DENY,
} as const;

export type HeldAnswer = (typeof HELD_ANSWER)[keyof typeof HELD_ANSWER];

export const HELD_OFFER = {
  ONCE_OR_ALWAYS: "once-or-always",
  ONCE_OR_SENDERS: "once-or-senders",
  ONCE: "once",
} as const;

export type HeldOffer = (typeof HELD_OFFER)[keyof typeof HELD_OFFER];

export type HeldCall = {
  readonly words: string;
  readonly waiting: boolean;
  readonly about: string | undefined;
  readonly answering: HeldAnswer | undefined;
  readonly note: string | undefined;
  readonly command: string | undefined;
  readonly offer: HeldOffer;
  readonly onAnswer: (answer: HeldAnswer, why?: string) => void;
};

function askWhyDenied(onAnswer: HeldCall["onAnswer"]) {
  askForWords({
    title: DENY_WHY_WORDS.LABEL,
    message: DENY_WHY_WORDS.PLACEHOLDER,
    kind: WORDS_KIND.NAME,
    acts: [
      {
        label: APPROVAL_PRESS_WORDS.DENY,
        takesBlank: true,
        onWords: (why) => onAnswer(HELD_ANSWER.DENY, why === "" ? undefined : why),
      },
    ],
  });
}

type ApprovalAnswering = Pick<HeldCall, "answering" | "command" | "offer" | "onAnswer">;

interface ApprovalPress {
  readonly label: string;
  readonly look: typeof BUTTON_LOOK.OUTLINED | typeof BUTTON_LOOK.PROMINENT;
  readonly onPress: () => void;
}

function approvalPresses({
  answering,
  offer,
  onAnswer,
}: Omit<ApprovalAnswering, "command">): readonly ApprovalPress[] {
  const always =
    answering === HELD_ANSWER.ALLOW_FOR_AGENT
      ? APPROVAL_PRESS_WORDS.ALLOWING
      : offer === HELD_OFFER.ONCE_OR_SENDERS
        ? APPROVAL_PRESS_WORDS.ALLOW_SENDERS
        : APPROVAL_PRESS_WORDS.ALLOW_FOR_AGENT;

  return [
    {
      label:
        answering === HELD_ANSWER.DENY ? APPROVAL_PRESS_WORDS.DENYING : APPROVAL_PRESS_WORDS.DENY,
      look: BUTTON_LOOK.OUTLINED,
      onPress: () => askWhyDenied(onAnswer),
    },
    ...(offer === HELD_OFFER.ONCE
      ? []
      : [
          {
            label: always,
            look: BUTTON_LOOK.OUTLINED,
            onPress: () => onAnswer(HELD_ANSWER.ALLOW_FOR_AGENT),
          },
        ]),
    {
      label:
        answering === HELD_ANSWER.ALLOW
          ? APPROVAL_PRESS_WORDS.ALLOWING
          : APPROVAL_PRESS_WORDS.ALLOW,
      look: BUTTON_LOOK.PROMINENT,
      onPress: () => onAnswer(HELD_ANSWER.ALLOW),
    },
  ];
}

function ApprovalPresses({ answering, command, offer, onAnswer }: ApprovalAnswering) {
  const large = useAccessibilitySize();
  const colors = useColors();

  const presses = approvalPresses({ answering, offer, onAnswer }).map((press) => (
    <Button key={press.label} {...press} disabled={answering !== undefined} />
  ));

  const row = large ? (
    <VStack alignment="leading" spacing={SPACE.S2}>
      {presses}
    </VStack>
  ) : (
    <HStack spacing={SPACE.S2}>{presses}</HStack>
  );

  if (command === undefined) return row;

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      {row}
      <Text
        modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
      >
        <Text>{ALWAYS_ALLOW_COMMAND_WORDS.BEFORE}</Text>
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" })]}>
          {command}
        </Text>
        <Text>{ALWAYS_ALLOW_COMMAND_WORDS.AFTER}</Text>
      </Text>
    </VStack>
  );
}

function NativeApprovalPresses({ answering, command, offer, onAnswer }: ApprovalAnswering) {
  const large = useAccessibilitySize();
  const colors = useColors();

  return (
    <>
      <View style={large ? styles.stackedPresses : styles.presses}>
        {approvalPresses({ answering, offer, onAnswer }).map((press) => (
          <NativeButton key={press.label} {...press} disabled={answering !== undefined} />
        ))}
      </View>
      {command === undefined ? null : (
        <NativeText style={[styles.line, { color: colors.TEXT_MUTED }]}>
          {ALWAYS_ALLOW_COMMAND_WORDS.BEFORE}
          <NativeText style={styles.command}>{command}</NativeText>
          {ALWAYS_ALLOW_COMMAND_WORDS.AFTER}
        </NativeText>
      )}
    </>
  );
}

function NativeNote({ words }: { readonly words: string }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.SETTINGS_GLYPH);
  useAnnounced(words, true);

  return (
    <View style={styles.note} accessible accessibilityLabel={words}>
      <SymbolView
        name={glyphSymbol(GLYPH.FAILED)}
        size={glyphBox(GLYPH.FAILED, size)}
        tintColor={colors.ATTENTION}
      />
      <NativeText style={[styles.line, styles.noteWords, { color: colors.TEXT_MUTED }]}>
        {words}
      </NativeText>
    </View>
  );
}

export function HeldCallBody({ held }: { readonly held: HeldCall }) {
  const colors = useColors();

  return (
    <View style={styles.body}>
      <NativeText
        style={[
          styles.line,
          styles.asks,
          { color: held.waiting ? colors.ATTENTION : colors.TEXT_MUTED },
        ]}
      >
        {held.words}
      </NativeText>
      {held.about === undefined ? null : (
        <NativeText style={[styles.line, { color: colors.TEXT_MUTED }]}>{held.about}</NativeText>
      )}
      {held.note === undefined ? null : <NativeNote words={held.note} />}
      {held.waiting ? (
        <NativeApprovalPresses
          answering={held.answering}
          command={held.command}
          offer={held.offer}
          onAnswer={held.onAnswer}
        />
      ) : null}
    </View>
  );
}

type HeldCallBannerProps = Pick<
  HeldCall,
  "answering" | "note" | "command" | "offer" | "onAnswer"
> & {
  readonly waiting: string;
  readonly asks: string;
};

export function HeldCallBanner({
  waiting,
  asks,
  answering,
  note,
  command,
  offer,
  onAnswer,
}: HeldCallBannerProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const hand = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      <HStack spacing={GLYPH_GAP.ROW}>
        <Image
          {...glyphImage(GLYPH.ASK_FIRST)}
          size={hand}
          color={colors.ATTENTION}
          modifiers={[accessibilityHidden()]}
        />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
            foregroundStyle(colors.ATTENTION),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ]}
        >
          {waiting}
        </Text>
      </HStack>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_TITLE }),
          foregroundStyle(colors.TEXT_BODY),
          lineLimit(large ? 8 : 2),
        ]}
      >
        {asks}
      </Text>
      {note === undefined ? null : <AskNote words={note} />}
      <ApprovalPresses answering={answering} command={command} offer={offer} onAnswer={onAnswer} />
    </VStack>
  );
}
