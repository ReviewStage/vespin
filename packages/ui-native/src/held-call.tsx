import { HStack, Image, ViewThatFits, VStack } from "@expo/ui/swift-ui";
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
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { askForWords, WORDS_KIND } from "./system-asks.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export const HELD_ANSWER = {
  ALLOW: APPROVAL_ANSWER.ALLOW,
  ALLOW_FOR_AGENT: APPROVAL_ANSWER.ALLOW_FOR_AGENT,
  ALLOW_FOR_TOOL: APPROVAL_ANSWER.ALLOW_FOR_TOOL,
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
  readonly toolAlways: string | undefined;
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

function ApprovalPresses({
  answering,
  command,
  offer,
  toolAlways,
  onAnswer,
}: Pick<HeldCall, "answering" | "command" | "offer" | "toolAlways" | "onAnswer">) {
  const large = useAccessibilitySize();
  const colors = useColors();
  const out = answering !== undefined;

  const deny =
    answering === HELD_ANSWER.DENY ? APPROVAL_PRESS_WORDS.DENYING : APPROVAL_PRESS_WORDS.DENY;

  const always =
    answering === HELD_ANSWER.ALLOW_FOR_AGENT
      ? APPROVAL_PRESS_WORDS.ALLOWING
      : offer === HELD_OFFER.ONCE_OR_SENDERS
        ? APPROVAL_PRESS_WORDS.ALLOW_SENDERS
        : APPROVAL_PRESS_WORDS.ALLOW_FOR_AGENT;

  const allow =
    answering === HELD_ANSWER.ALLOW ? APPROVAL_PRESS_WORDS.ALLOWING : APPROVAL_PRESS_WORDS.ALLOW;

  const tool =
    answering === HELD_ANSWER.ALLOW_FOR_TOOL ? APPROVAL_PRESS_WORDS.ALLOWING : toolAlways;

  const presses = (
    <>
      <Button
        key={deny}
        label={deny}
        look={BUTTON_LOOK.OUTLINED}
        disabled={out}
        onPress={() => askWhyDenied(onAnswer)}
      />
      {offer === HELD_OFFER.ONCE ? null : (
        <Button
          key={always}
          label={always}
          look={BUTTON_LOOK.OUTLINED}
          disabled={out}
          onPress={() => onAnswer(HELD_ANSWER.ALLOW_FOR_AGENT)}
        />
      )}
      {tool === undefined ? null : (
        <Button
          key={tool}
          label={tool}
          look={BUTTON_LOOK.OUTLINED}
          disabled={out}
          onPress={() => onAnswer(HELD_ANSWER.ALLOW_FOR_TOOL)}
        />
      )}
      <Button
        key={allow}
        label={allow}
        disabled={out}
        onPress={() => onAnswer(HELD_ANSWER.ALLOW)}
      />
    </>
  );

  const stacked = (
    <VStack alignment="leading" spacing={SPACE.S2}>
      {presses}
    </VStack>
  );

  const row = large ? (
    stacked
  ) : (
    <ViewThatFits axes="horizontal">
      <HStack spacing={SPACE.S2}>{presses}</HStack>
      {stacked}
    </ViewThatFits>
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

export function HeldCallBody({ held }: { readonly held: HeldCall }) {
  const colors = useColors();

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
          foregroundStyle(held.waiting ? colors.ATTENTION : colors.TEXT_MUTED),
        ]}
      >
        {held.words}
      </Text>
      {held.about === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {held.about}
        </Text>
      )}
      {held.note === undefined ? null : <AskNote words={held.note} />}
      {held.waiting ? (
        <ApprovalPresses
          answering={held.answering}
          command={held.command}
          offer={held.offer}
          toolAlways={held.toolAlways}
          onAnswer={held.onAnswer}
        />
      ) : null}
    </VStack>
  );
}

type HeldCallBannerProps = Pick<
  HeldCall,
  "answering" | "note" | "command" | "offer" | "toolAlways" | "onAnswer"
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
  toolAlways,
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
      <ApprovalPresses
        answering={answering}
        command={command}
        offer={offer}
        toolAlways={toolAlways}
        onAnswer={onAnswer}
      />
    </VStack>
  );
}
