import { HStack, Image, Button as SwiftUIButton, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  foregroundStyle,
} from "@expo/ui/swift-ui/modifiers";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { ASK_PRESS, unnamedStep, unpickedAskWords } from "@repo/features/inbox-ask-words";
import { fieldValueOf, type InboxDraft, picksNone } from "@repo/features/inbox-draft";
import {
  decideButtons,
  type InboxDecideAsk,
  type InboxKnownAsk,
} from "@repo/features/inbox-list-model";
import { stepParts } from "@repo/features/inbox-step-parts";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  type InboxField,
  type InboxOption,
  type InboxOptionMedia,
  type InboxOptionPage,
  type InboxReplyKind,
  knownOptionMedia,
  NONE_OF_THESE,
  optionsCarryMedia,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import type { ChatAnswerShown } from "@repo/features/manager-chat-ask";
import { storedTitle } from "@repo/features/plain-words";
import { Predicate } from "effect";
import { type ReactNode, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import {
  ANSWER_FIELD,
  type AnswerField,
  type AnswerFieldKind,
  AnswerFields,
  type AskAct,
  AskActs,
  type AskStep,
  StepList,
} from "./ask-card.js";
import { CHOICE_LIST_LOOK, type Choice, ChoiceList, type ChoiceListLook } from "./choice-list.js";
import { CHOICE_MEDIA, type ChoiceMedia } from "./choice-media.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import type { PictureRef } from "./picture-source.js";
import { Text } from "./text.js";
import type { ThreadMessage } from "./thread-page.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const FIELD_KIND = {
  [INBOX_FIELD.TEXT]: ANSWER_FIELD.TEXT,
  [INBOX_FIELD.NUMBER]: ANSWER_FIELD.NUMBER,
  [INBOX_FIELD.SELECT]: ANSWER_FIELD.SELECT,
  [INBOX_FIELD.BOOLEAN]: ANSWER_FIELD.BOOLEAN,
} as const satisfies Record<(typeof INBOX_FIELD)[keyof typeof INBOX_FIELD], AnswerFieldKind>;

export interface OptionMediaDoors {
  readonly source: (attachmentId: string) => PictureRef | null | undefined;
  readonly retry: (attachmentId: string) => void;
  readonly openPage: (page: InboxOptionPage) => void;
  readonly openLink: (address: string) => void;
  readonly openVideoElsewhere: () => void;
  readonly repository: string | null | undefined;
}

const PICTURE_WORD = "Picture";
const RECORDING_WORD = "Recording";
const SOUND_CLIP_WORD = "Sound clip";

function cardMedia(piece: InboxOptionMedia, doors: OptionMediaDoors): ChoiceMedia {
  switch (piece.type) {
    case INBOX_OPTION_MEDIA.FILE: {
      const recording = isVideoType(piece.mediaType);
      const source = doors.source(piece.attachmentId);

      if (isAudioType(piece.mediaType)) {
        return {
          kind: CHOICE_MEDIA.AUDIO,
          title: piece.caption ?? SOUND_CLIP_WORD,
          source,
          onRetry: () => doors.retry(piece.attachmentId),
        };
      }

      return {
        kind: recording ? CHOICE_MEDIA.VIDEO : CHOICE_MEDIA.PICTURE,
        title: piece.caption ?? (recording ? RECORDING_WORD : PICTURE_WORD),
        caption: piece.caption,
        source,
        ...(recording && piece.marks !== undefined ? { marks: piece.marks } : undefined),
        onRetry: () => doors.retry(piece.attachmentId),
        onOpen: recording ? doors.openVideoElsewhere : undefined,
      };
    }

    case INBOX_OPTION_MEDIA.PAGE:
      return {
        kind: CHOICE_MEDIA.PAGE,
        title: piece.title,
        onOpen: () => doors.openPage(piece),
      };
    case INBOX_OPTION_MEDIA.LINK:
      return {
        kind: CHOICE_MEDIA.LINK,
        title: piece.label ?? piece.url,
        onOpen: () => doors.openLink(piece.url),
      };
  }
}

export function cardChoice(option: InboxOption, doors: OptionMediaDoors): Choice {
  const media = knownOptionMedia(option).map((piece) => cardMedia(piece, doors));

  return { label: option.label, detail: option.detail, media };
}

export function stepOf(step: string, at: number): AskStep {
  const { say, fences } = stepParts(step);

  return { words: say === "" ? unnamedStep(at) : say, code: fences.map((fence) => fence.code) };
}

export function cardFields(
  fields: readonly InboxField[],
  draft: InboxDraft,
): readonly AnswerField[] {
  return fields.map((field) => {
    const value = fieldValueOf(draft, field.label);

    return {
      kind: FIELD_KIND[field.type],
      label: field.label,
      required: field.required === true,
      value: Predicate.isBoolean(value) ? value : value === undefined ? "" : String(value),
      options: field.options,
      recommended: field.recommended,
      maxLength: INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS,
    };
  });
}

type DoReply = typeof INBOX_REPLY.DONE | typeof INBOX_REPLY.NOT_DONE;

function settledPress({ press }: Pick<InboxDraft, "press">): DoReply | undefined {
  return press === INBOX_REPLY.DONE || press === INBOX_REPLY.NOT_DONE ? press : undefined;
}

export function doActs(
  decision: InboxReplyKind | undefined,
  press?: ((reply: DoReply) => void) | undefined,
): readonly AskAct[] {
  return [
    {
      label: ASK_PRESS.DONE,
      symbol: GLYPH.CHECK,
      pressed: decision === INBOX_REPLY.DONE,
      onPress: press === undefined ? undefined : () => press(INBOX_REPLY.DONE),
    },
    {
      label: ASK_PRESS.NOT_DONE,
      symbol: GLYPH.UNDO,
      quiet: true,
      pressed: decision === INBOX_REPLY.NOT_DONE,
      onPress: press === undefined ? undefined : () => press(INBOX_REPLY.NOT_DONE),
    },
  ];
}

export function decideActs(
  ask: Pick<InboxDecideAsk, "options"> & Parameters<typeof recommendedLabels>[0],
  picks: readonly string[],
  pick?: ((labels: readonly string[]) => void) | undefined,
): readonly AskAct[] {
  const recommended = recommendedLabels(ask);

  return ask.options.map((option, at) => {
    const picked = picks.includes(option.label);

    return {
      label: option.label,
      symbol: at === 0 ? GLYPH.CHECK : GLYPH.UNDO,
      pressed: picked,
      recommended: recommended.includes(option.label),
      onPress: pick === undefined ? undefined : () => pick(picked ? [] : [option.label]),
    };
  });
}

const OPEN_HEARD = { OPEN: "Expanded", FOLDED: "Collapsed" } as const;

function FoldedAskCard({
  ask,
  children,
}: {
  readonly ask: InboxKnownAsk;
  readonly children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  const label = unpickedAskWords(ask);

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      <SwiftUIButton
        onPress={() => setOpen((was) => !was)}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(label),
          accessibilityValue(open ? OPEN_HEARD.OPEN : OPEN_HEARD.FOLDED),
        ]}
      >
        <HStack alignment="center" spacing={GLYPH_GAP.COMPACT}>
          <Image
            {...glyphImage(open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
            size={glyph}
            color={colors.TEXT_MUTED}
            modifiers={[accessibilityHidden()]}
          />
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {label}
          </Text>
        </HStack>
      </SwiftUIButton>
      {open ? children : null}
    </VStack>
  );
}

function SettledAskBody({
  ask,
  draft,
  title,
  links,
  doors,
  look = CHOICE_LIST_LOOK.ROWS,
}: {
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
  readonly title: string;
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
  readonly doors?: OptionMediaDoors | undefined;
  readonly look?: ChoiceListLook | undefined;
}): ReactNode {
  const linked = { repository: links.repository, onOpenLink: links.openLink };

  if (ask.type === INBOX_ASK.DECIDE) {
    const rows = (
      <ChoiceList
        choices={ask.options.map((option) =>
          doors === undefined
            ? { label: option.label, detail: option.detail }
            : cardChoice(option, doors),
        )}
        recommended={recommendedLabels(ask)}
        picked={draft.choices}
        multiple={ask.multiple === true}
        look={look}
        none={
          optionsCarryMedia(ask) ? { label: NONE_OF_THESE, picked: picksNone(draft) } : undefined
        }
        {...linked}
      />
    );

    return look === CHOICE_LIST_LOOK.ROWS && decideButtons(ask) ? (
      <AskActs rows={rows} acts={decideActs(ask, draft.choices)} />
    ) : (
      rows
    );
  }

  if (ask.type === INBOX_ASK.DO) {
    return (
      <StepList
        steps={ask.steps.length === 0 ? [{ words: title, code: [] }] : ask.steps.map(stepOf)}
        ticked={draft.steps ?? []}
        acts={doActs(settledPress(draft))}
        {...linked}
      />
    );
  }

  if (ask.type === INBOX_ASK.SETUP || ask.fields === undefined) return null;

  return <AnswerFields fields={cardFields(ask.fields, draft)} />;
}

export function SettledAskCard({
  folded = false,
  ...props
}: {
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
  readonly title: string;
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
  readonly doors?: OptionMediaDoors | undefined;
  readonly look?: ChoiceListLook | undefined;
  readonly folded?: boolean | undefined;
}): ReactNode {
  const body = <SettledAskBody {...props} />;

  return folded ? <FoldedAskCard ask={props.ask}>{body}</FoldedAskCard> : body;
}

export function chatAnswerParts(
  answer: ChatAnswerShown,
  links: Pick<OptionMediaDoors, "repository" | "openLink">,
  doors?: OptionMediaDoors | undefined,
): Pick<ThreadMessage, "stamp" | "answered" | "values"> {
  const { ask } = answer;

  return {
    stamp: answer.stamp,
    values: answer.values,
    answered:
      ask === undefined ? undefined : (
        <SettledAskCard
          ask={ask.ask}
          draft={ask.draft}
          title={storedTitle(ask.title)}
          links={links}
          doors={doors}
          folded={ask.folded}
        />
      ),
  };
}
