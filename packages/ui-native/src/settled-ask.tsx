import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { stepsTallyWords, unpickedAskWords } from "@repo/features/inbox-ask-words";
import {
  allStepsTicked,
  fieldValueOf,
  type InboxDraft,
  picksNone,
} from "@repo/features/inbox-draft";
import type { InboxDoAsk, InboxKnownAsk } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_OPTION_MEDIA,
  type InboxField,
  type InboxOption,
  type InboxOptionMedia,
  type InboxOptionPage,
  knownOptionMedia,
  LINKED_MEDIA,
  linkedMediaOf,
  NONE_OF_THESE,
  optionsCarryMedia,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import type { ChatAnswerShown } from "@repo/features/manager-chat-ask";
import { linkLabels } from "@repo/features/mention-link";
import { storedTitle } from "@repo/features/plain-words";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { ANSWER_FIELD, type AnswerFieldKind, drawnValue } from "./answer-field-model.js";
import type { AnswerField } from "./ask-card.js";
import { AnsweredFields, StepList } from "./ask-rows.js";
import { CHOICE_LIST_LOOK, type Choice, ChoiceList, type ChoiceListLook } from "./choice-list.js";
import { CHOICE_MEDIA, type ChoiceMedia } from "./choice-media.js";
import { GLYPH } from "./glyph.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText as Text } from "./native-text.js";
import type { PictureRef } from "./picture-source.js";
import { Press } from "./press.js";
import { useRecycledRowState } from "./recycled-row.js";
import type { RowMedia } from "./thread-media-model.js";
import type { ThreadMessage } from "./thread-message.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  folded: { gap: SPACE.S2 },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: GLYPH_GAP.COMPACT,
  },
  foldWords: { flexShrink: 1, fontSize: ROLE_SIZE.TIME },
});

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
    case INBOX_OPTION_MEDIA.AGENT_PAGE:
      return {
        kind: CHOICE_MEDIA.PAGE,
        title: piece.title,
        onOpen: () => doors.openPage(piece),
      };
    case INBOX_OPTION_MEDIA.LINK: {
      const linked = linkedMediaOf(piece.url);

      if (linked === undefined) {
        return {
          kind: CHOICE_MEDIA.LINK,
          title: piece.label ?? piece.url,
          onOpen: () => doors.openLink(piece.url),
        };
      }

      const recording = linked === LINKED_MEDIA.RECORDING;

      return {
        kind: recording ? CHOICE_MEDIA.VIDEO : CHOICE_MEDIA.PICTURE,
        title: piece.label ?? (recording ? RECORDING_WORD : PICTURE_WORD),
        caption: piece.label,
        source: piece.url,
        onOpen: recording ? () => doors.openLink(piece.url) : undefined,
      };
    }
  }
}

export function cardChoice(option: InboxOption, doors: OptionMediaDoors): Choice {
  const media = knownOptionMedia(option).map((piece) => cardMedia(piece, doors));

  return { label: option.label, detail: option.detail, media };
}

export function optionMedia(ask: InboxKnownAsk, doors: OptionMediaDoors): readonly RowMedia[] {
  if (ask.type !== INBOX_ASK.DECIDE) return [];

  return ask.options.flatMap((option) =>
    knownOptionMedia(option)
      .map((piece) => cardMedia(piece, doors))
      .flatMap(({ kind, source, title, caption }): readonly RowMedia[] =>
        kind === CHOICE_MEDIA.PICTURE || kind === CHOICE_MEDIA.VIDEO
          ? [{ kind, source, name: title, caption, by: linkLabels(option.label) }]
          : [],
      ),
  );
}

export function cardFields(
  fields: readonly InboxField[],
  draft: InboxDraft,
): readonly AnswerField[] {
  return fields.map((field) => ({
    kind: FIELD_KIND[field.type],
    label: field.label,
    required: field.required === true,
    value: drawnValue(fieldValueOf(draft, field.label)),
    options: field.options,
    recommended: field.recommended,
    maxLength: INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS,
  }));
}

export function doSteps(ask: InboxDoAsk, title: string): readonly string[] {
  return ask.steps.length === 0 ? [title] : ask.steps;
}

const OPEN_HEARD = { OPEN: "Expanded", FOLDED: "Collapsed" } as const;

function FoldedAskCard({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useRecycledRowState(false);
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <View style={styles.folded}>
      <Press
        onPress={() => setOpen((was) => !was)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: open ? OPEN_HEARD.OPEN : OPEN_HEARD.FOLDED }}
        style={styles.fold}
      >
        <NativeGlyph
          glyph={open ? GLYPH.UNFOLDED : GLYPH.FOLDED}
          size={glyph}
          color={colors.TEXT_MUTED}
        />
        <Text style={[styles.foldWords, { color: colors.TEXT_MUTED }]}>{label}</Text>
      </Press>
      {open ? children : null}
    </View>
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
    return (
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
  }

  if (ask.type === INBOX_ASK.DO) {
    return (
      <StepList
        steps={doSteps(ask, title)}
        ticked={draft.steps ?? []}
        all={allStepsTicked(ask, draft)}
        selectAll={draft.press === undefined}
        {...linked}
      />
    );
  }

  if (ask.type === INBOX_ASK.SETUP || ask.fields === undefined) return null;

  return <AnsweredFields fields={cardFields(ask.fields, draft)} />;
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
  const { ask, draft, title } = props;
  const body = <SettledAskBody {...props} />;

  if (folded) return <FoldedAskCard label={unpickedAskWords(ask)}>{body}</FoldedAskCard>;

  if (ask.type === INBOX_ASK.DO && draft.press !== undefined) {
    return (
      <FoldedAskCard label={stepsTallyWords(draft.steps ?? [], doSteps(ask, title).length)}>
        {body}
      </FoldedAskCard>
    );
  }

  return body;
}

export function chatAnswerParts(
  answer: ChatAnswerShown,
  links: Pick<OptionMediaDoors, "repository" | "openLink">,
  doors?: OptionMediaDoors | undefined,
): Pick<ThreadMessage, "stamp" | "answered" | "answeredMedia" | "values"> {
  const { ask } = answer;

  return {
    stamp: answer.stamp,
    values: answer.values,
    answeredMedia:
      ask === undefined || ask.folded || doors === undefined
        ? undefined
        : optionMedia(ask.ask, doors),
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
