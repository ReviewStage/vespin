// inbox-ask.tsx -- the box under a thread, its open ask's controls standing inside it over the field, an open ask's own card answered in place where a chat stands it, an answered ask's controls as the answer left them and a withdrawn or replaced ask's stepped back in the thread, and the thread's ⋯ menu: a decide's options, a do's steps with Mark done and Couldn't do it, an answer's fields, the composer that sends them with a note, replies, or starts a new thread with the agent, its empty Send a notice's Got it, and its ⋯ menu as the panel's row menu: Copy link, Mark as read or unread, Remind me, and Resolve.

import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import {
  ASK_PRESS,
  askHeadWords,
  INBOX_BOX_WORDS,
  RESOLVE,
  unnamedStep,
} from "@repo/features/inbox-ask-words";
import { type InboxRow, inboxThreadOfRow } from "@repo/features/inbox-digest";
import {
  doDecision,
  EMPTY_INBOX_DRAFT,
  fieldValueOf,
  type InboxDraft,
  picksNone,
  shownTicks,
  stepParts,
  withDoPress,
  withNoneOfThese,
  withPicks,
  withStep,
  withValue,
} from "@repo/features/inbox-draft";
import { waitingOnWords } from "@repo/features/inbox-feed-model";
import {
  ANSWER_TONE,
  decideButtons,
  INBOX_MEDIA,
  INBOX_READ_MARK,
  type InboxKnownAsk,
  type InboxThreadMessage,
  isUnread,
  knownAsk,
  sentStamp,
} from "@repo/features/inbox-list-model";
import { type InboxAnsweredAsk, inboxAnsweredAsks } from "@repo/features/inbox-settled-asks";
import {
  filesLost,
  UNDELIVERED_FILES_LOST,
  type UndeliveredReply,
} from "@repo/features/inbox-undelivered";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxField,
  type InboxItem,
  type InboxMessage,
  type InboxOption,
  type InboxOptionMedia,
  type InboxOptionPage,
  knownOptionMedia,
  NONE_OF_THESE,
  openAskOf,
  optionsCarryMedia,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskOf } from "@repo/features/manager-chat-ask";
import { cardTitle } from "@repo/features/plain-words";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  ANSWER_FIELD,
  type AnswerField,
  type AnswerFieldKind,
  AnswerFields,
  ArchivedNote,
  ASK_GLYPH,
  AskActs,
  AskNote,
  type AskStep,
  type BarAction,
  type BarFootItem,
  type BarMenu,
  CHOICE_MEDIA,
  type Choice,
  ChoiceList,
  type ChoiceMedia,
  Composer,
  ComposerFoot,
  ComposerInCard,
  GLYPH,
  HeldAsk,
  MentionSuggestions,
  type MessageParts,
  OpenAskCard,
  type PictureRef,
  ResolvableAsk,
  SkillSuggestions,
  StepList,
  SteppedBack,
  type ThreadMessage,
  UndeliveredReply as UndeliveredAnswer,
  type UndeliveredLine,
} from "@repo/ui-native";
import { Predicate } from "effect";
import { type ReactNode, useMemo, useState } from "react";
import { useAgentBox } from "../agents/agent-box.js";
import { useFollowedAgent, useShownAgent, useUnarchive } from "../agents/use-agent.js";
import { messageFiles } from "../inbox/message-files.js";
import type { InboxThreadHeld, ThreadFiles } from "../inbox/use-inbox.js";
import {
  type ThreadAnswer,
  useThreadAnswer,
  useThreadDraft,
  useUndeliveredShown,
} from "../inbox/use-thread-answer.js";
import { useNewestNote } from "../newest-note.js";
import {
  attachedFiles,
  dropPictures,
  PICKER_FAILED,
  pickPictures,
  takePastedText,
  takePictures,
} from "../use-attached-pictures.js";
import { useDictation } from "../use-dictation.js";
import { useMentionOffer } from "../use-mention-offer.js";
import { usePillField } from "../use-pill-field.js";
import { useSkillOffer } from "../use-skill-offer.js";
import { REMIND_ME } from "./inbox-remind.js";

/** The ⋯ menu a thread's bar holds. */
const THREAD_MORE = { label: "More", symbol: GLYPH.MORE } as const;

/** The box's + item that attaches pictures, as an agent's composer names it. */
const ATTACH_PHOTOS = { label: "Photos", symbol: GLYPH.ATTACH } as const;

/** Each field type an answer ask names, as the card draws it. */
const FIELD_KIND = {
  [INBOX_FIELD.TEXT]: ANSWER_FIELD.TEXT,
  [INBOX_FIELD.NUMBER]: ANSWER_FIELD.NUMBER,
  [INBOX_FIELD.SELECT]: ANSWER_FIELD.SELECT,
  [INBOX_FIELD.BOOLEAN]: ANSWER_FIELD.BOOLEAN,
} as const satisfies Record<(typeof INBOX_FIELD)[keyof typeof INBOX_FIELD], AnswerFieldKind>;

/**
 * What a field typed as `kind` holds once its words are `typed`: words, a
 * number where they read as one, or nothing where they are empty. Note that
 * a number's comma is read as its decimal point, since the decimal pad types
 * one in many regions, and words that read as no number are kept as typed,
 * so the box holds the answer back (`use-thread-answer.ts`) rather than send
 * it without them.
 */
function typedValue(
  kind: AnswerFieldKind,
  typed: string | boolean,
): string | number | boolean | undefined {
  if (Predicate.isBoolean(typed)) return typed;

  if (typed.trim() === "") return undefined;

  if (kind !== ANSWER_FIELD.NUMBER) return typed;
  const number = Number(typed.trim().replace(",", "."));

  return Number.isFinite(number) ? number : typed;
}

/** What an open ask's option media is opened and drawn by: each file's bytes as read, a page in the app or Safari, an address in Safari, and a recording the player cannot read on the web. */
export interface OptionMediaDoors {
  /** What a file is drawn from: a picture or a recording kept by its id, or a clip's file once read; none while on its way, and `null` where it could not be read. */
  readonly source: (attachmentId: string) => PictureRef | null | undefined;
  /** Reads a file whose bytes could not be read again. */
  readonly retry: (attachmentId: string) => void;
  readonly openPage: (page: InboxOptionPage) => void;
  readonly openLink: (address: string) => void;
  readonly openVideoElsewhere: () => void;
  /** The repository of what holds the thread, `owner/name`, whose GitHub pages a step's words draw as its files' chips. */
  readonly repository: string | null | undefined;
}

/** What a picture's, a recording's, and a sound clip's tile is called where its agent gave it no caption, as the CLI names each. */
const PICTURE_WORD = "Picture";
const RECORDING_WORD = "Recording";
const SOUND_CLIP_WORD = "Sound clip";

/** One piece of an option's media as the card draws it: a file from its bytes as read, under its caption, and a page or an address opened through `doors`. */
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

/** An option as the card draws it: its label, its detail, and its media. */
function cardChoice(option: InboxOption, doors: OptionMediaDoors): Choice {
  const media = knownOptionMedia(option).map((piece) => cardMedia(piece, doors));

  return { label: option.label, detail: option.detail, media };
}

/** A do ask's step as the list draws it: its words, named by its place where it is a fence alone, and its fences' code under it, as the panel's box splits it (`stepParts`). */
function stepOf(step: string, at: number): AskStep {
  const { say, fences } = stepParts(step);

  return { words: say === "" ? unnamedStep(at) : say, code: fences.map((fence) => fence.code) };
}

/** An answer ask's fields as the card draws them, each holding what `draft` gives it. */
function cardFields(fields: readonly InboxField[], draft: InboxDraft): readonly AnswerField[] {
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

/** The files an open ask's options carry, by attachment and kind, which the thread reads beside its messages' own. */
export function openAskFiles(item: InboxItem) {
  const ask = openAsk(item);

  if (ask?.type !== INBOX_ASK.DECIDE) return [];

  return ask.options.flatMap((option) =>
    knownOptionMedia(option).flatMap((piece) =>
      piece.type === INBOX_OPTION_MEDIA.FILE ? [piece] : [],
    ),
  );
}

/** How an open ask's option file is read beside the thread's own: a recording, a sound clip, or a picture. */
function askFileKind(mediaType: string) {
  if (isVideoType(mediaType)) return INBOX_MEDIA.VIDEO;

  return isAudioType(mediaType) ? INBOX_MEDIA.AUDIO : INBOX_MEDIA.PICTURE;
}

/** The files an open ask's options carry as the thread's files are read (`useThreadMedia`), each by its kind. */
export function openAskMedia(item: InboxItem) {
  return openAskFiles(item).map((file) => ({
    kind: askFileKind(file.mediaType),
    attachmentId: file.attachmentId,
    name: "",
    mediaType: file.mediaType,
  }));
}

/** The thread's open ask, where it stands open and this build knows it; none otherwise. */
function openAsk(item: InboxItem) {
  if (item.status !== INBOX_STATUS.OPEN) return undefined;
  const asking = openAskOf(item.thread ?? []);

  return asking === undefined || !knownAsk(asking.ask) ? undefined : asking.ask;
}

/** Whether the open ask's controls stand over the box, which are its answer, the box's words going beside them as a note: any ask but one of words alone. */
function controlsStand(item: InboxItem): boolean {
  const ask = openAsk(item);

  return ask !== undefined && (ask.type !== INBOX_ASK.ANSWER || ask.fields !== undefined);
}

/**
 * The open ask's controls, standing inside the box over its field, as the
 * panel's box holds them as its body (`inbox-answer-box.tsx`), with the ×
 * at their top end that resolves the thread without answering, as the
 * panel's question's × does, at once with Undo (`answer.resolve`). A notice
 * asking nothing has none: its Got it is the box's empty Send, as the
 * panel's is. None where nothing is asked, and an ask of words alone, whose
 * box is its answer, draws none and so no ×, as the panel's draws none.
 */
function OpenAskControls({
  item,
  answer,
  draft,
  doors,
}: {
  readonly item: InboxItem;
  readonly answer: ThreadAnswer;
  /** The draft on the box, which its picks and fields stand from. */
  readonly draft: InboxDraft;
  readonly doors: OptionMediaDoors;
}): ReactNode {
  const ask = openAsk(item);

  if (ask === undefined || !controlsStand(item)) return null;

  return (
    <ResolvableAsk resolve={{ label: RESOLVE, onPress: answer.resolve }}>
      <AskControls
        item={item}
        ask={ask}
        draft={draft}
        answer={answer}
        doors={doors}
        inPlace={false}
      />
    </ResolvableAsk>
  );
}

/** Whether an open ask is answered by one press in place (`InPlaceAsk`): a decide of one pick with no None of these, or a do, by its Mark done or Couldn't do it; any other is filled in and sent. */
function answersOnPress(ask: InboxKnownAsk): boolean {
  if (ask.type === INBOX_ASK.DO) return true;

  return ask.type === INBOX_ASK.DECIDE && ask.multiple !== true && !optionsCarryMedia(ask);
}

/**
 * The open ask's controls as `OpenAskControls` stands them, as the panel's
 * box draws them (`inbox-ask-controls.tsx`), each attaching its answer to
 * the reply rather than sending it, and each press or pick taking it off
 * again pressed again, the box's Send sending it with the note: a decide's
 * options to pick, the recommended tagged, or its two presses where it is a
 * yes or no in other words (`decideButtons`) and they fit on one line, the
 * first going ahead and the second holding back; a do's steps to tick, each with its code under it,
 * then Mark done, which ticks every one, and Couldn't do it; or an answer's
 * fields to fill, a text field stopping at the panel's most.
 * `inPlace`, where a chat stands the ask's own card (`InPlaceAsk`), the
 * press that answers a one-press ask (`answersOnPress`) sends at once
 * instead: a decide's pick alone, leaving the box as it stands, and a do's
 * press with the steps ticked and the box's draft, as its Send would.
 */
function AskControls({
  item,
  ask,
  draft,
  answer,
  doors,
  inPlace,
}: {
  readonly item: InboxItem;
  readonly ask: NonNullable<ReturnType<typeof openAsk>>;
  readonly draft: InboxDraft;
  readonly answer: ThreadAnswer;
  readonly doors: OptionMediaDoors;
  readonly inPlace: boolean;
}): ReactNode {
  const { onDraft } = answer;
  const sends = inPlace && answersOnPress(ask);

  if (ask.type === INBOX_ASK.DECIDE) {
    const cards = optionsCarryMedia(ask);
    const recommended = recommendedLabels(ask);

    // A pick of `choices`: sent alone at once where the card answers on a press, or attached to the box's reply. Note that a card answering on a press shows nothing picked, whatever the box holds, so a press on any option always sends that option.
    const pick = (choices: readonly string[]) =>
      sends
        ? answer.sendAnswer(withPicks(EMPTY_INBOX_DRAFT, choices))
        : onDraft(withPicks(draft, choices));

    const picks = sends ? [] : draft.choices;

    const rows = (
      <ChoiceList
        choices={ask.options.map((option) => cardChoice(option, doors))}
        recommended={recommended}
        picked={picks}
        multiple={ask.multiple === true}
        // Note that a pick of several says so over its options, in the panel's words, since its round marks read as a pick of one until something is picked.
        title={ask.multiple === true ? askHeadWords(ask, undefined) : undefined}
        onChange={pick}
        repository={doors.repository}
        onOpenLink={doors.openLink}
        none={
          cards
            ? {
                label: NONE_OF_THESE,
                picked: picksNone(draft),
                onPress: () => onDraft(withNoneOfThese(draft)),
              }
            : undefined
        }
      />
    );

    if (!decideButtons(ask)) return rows;

    // Note that a yes or no stands as its two presses only where they fit on one line, and as the same rows as any decide where they don't (`AskActs`).
    return (
      <AskActs
        rows={rows}
        acts={ask.options.map((option, at) => {
          const picked = picks.includes(option.label);

          return {
            label: option.label,
            symbol: at === 0 ? GLYPH.CHECK : GLYPH.UNDO,
            pressed: picked,
            recommended: recommended.includes(option.label),
            onPress: () => pick(picked ? [] : [option.label]),
          };
        })}
      />
    );
  }

  if (ask.type === INBOX_ASK.DO) {
    // Note that a press attaches its decision to the reply and takes it off pressed again, the box's Send sending it with the note, as the panel's presses do.
    const press = (reply: typeof INBOX_REPLY.DONE | typeof INBOX_REPLY.NOT_DONE) =>
      sends ? answer.send({ ...draft, press: reply }) : onDraft(withDoPress(ask, draft, reply));

    const decision = doDecision(ask, draft);

    return (
      <StepList
        steps={ask.steps.length === 0 ? [{ words: item.title, code: [] }] : ask.steps.map(stepOf)}
        ticked={shownTicks(ask, draft)}
        onToggle={(at) => onDraft(withStep(ask, draft, at))}
        repository={doors.repository}
        onOpenLink={doors.openLink}
        acts={[
          {
            label: ASK_PRESS.DONE,
            symbol: GLYPH.CHECK,
            pressed: decision === INBOX_REPLY.DONE,
            onPress: () => press(INBOX_REPLY.DONE),
          },
          {
            label: ASK_PRESS.NOT_DONE,
            symbol: GLYPH.UNDO,
            quiet: true,
            pressed: decision === INBOX_REPLY.NOT_DONE,
            onPress: () => press(INBOX_REPLY.NOT_DONE),
          },
        ]}
      />
    );
  }

  if (ask.fields === undefined) return null;

  const fields = cardFields(ask.fields, draft);

  return (
    <AnswerFields
      fields={fields}
      onChange={(label, typed) => {
        const kind = fields.find((field) => field.label === label)?.kind ?? ANSWER_FIELD.TEXT;
        onDraft(withValue(draft, label, typedValue(kind, typed)));
      }}
    />
  );
}

/**
 * An ask that no longer waits, as the panel's settled thread stands it,
 * taking nothing, so what was asked still reads once the thread is settled:
 * an answered ask at the head of the reply that answered it, with `draft`
 * the answer it left (a decide's picks checked, a do's steps ticked, its
 * press said by the reply's stamp over it, an answer's fields as filled),
 * or a withdrawn or replaced ask on its own message, stepped back with
 * nothing picked (`HeldAskCard`). Note that an option's media stands with
 * the agent's message rather than here, since the thread draws a settled
 * ask's files there.
 */
function SettledAskCard({
  ask,
  draft,
  title,
  links,
  doors,
}: {
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
  /** The thread's title, which stands as the one step of a do that names none. */
  readonly title: string;
  /** What a link or a chip in an option's or a step's words opens with, as the open card's. */
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
  /** What its options' media is drawn from and opened by, where the card stands for an ask still open whose message draws its media no other way, as one held for another member; none where the message draws its media itself. */
  readonly doors?: OptionMediaDoors | undefined;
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
        // Note that a pick of None of these stands checked on its own row, as the open card offered it, since no option is checked.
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
        steps={ask.steps.length === 0 ? [{ words: title, code: [] }] : ask.steps.map(stepOf)}
        ticked={draft.steps ?? []}
        {...linked}
      />
    );
  }

  if (ask.fields === undefined) return null;

  return <AnswerFields fields={cardFields(ask.fields, draft)} />;
}

/** What a reply draws of the answer it carries (`answeredParts`), each named, so it stands over what the reply carried before. */
interface AnsweredParts {
  readonly answered: ThreadMessage["answered"];
  readonly stamp: ThreadMessage["stamp"];
  readonly values: ThreadMessage["values"];
}

/**
 * What a reply that answered an ask draws of its answer, as the classic
 * thread draws it wherever the reply stands, its page or a feed card: the
 * ask's card at its head, its picks checked (`SettledAskCard`), saying all
 * its stamp and values would but for a do's press, which its stamp still
 * says; and its stamp and values alone where it answered no ask with
 * controls (`answered` none).
 */
export function answeredParts(
  message: Pick<InboxThreadMessage, "stamp" | "values">,
  answered: InboxAnsweredAsk | undefined,
  card: {
    readonly title: string;
    readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
  },
): AnsweredParts {
  const { stamp } = message;

  return {
    answered:
      answered === undefined ? undefined : (
        <SettledAskCard
          ask={answered.ask}
          draft={answered.draft}
          title={card.title}
          links={card.links}
        />
      ),
    values: answered === undefined ? message.values : undefined,
    stamp:
      stamp === undefined || answered?.stamped === false
        ? undefined
        : { words: stamp.words, ahead: stamp.tone === ANSWER_TONE.AHEAD },
  };
}

/** What a link or a chip in an Inbox message's words, or its ask's options, opens with. */
export type RowMessageLinks = Pick<OptionMediaDoors, "repository" | "openLink">;

/** An item's files as a surface away from its thread reads them, where a video the system's player cannot read opens, and what they are read under where the surface's pictures are another owner's (`pictureScope`). */
export interface RowFiles {
  readonly files: ThreadFiles;
  readonly openElsewhere: () => void;
  readonly scope?: ((drawn: ReactNode) => ReactNode) | undefined;
}

/**
 * An Inbox item's messages, `thread` read off its row's tail
 * (`inboxThreadMessages`), each as the classic thread draws it wherever it
 * stands away from its own page, a feed's card or a Manager's thread: its
 * files over its words and the pictures its words name as their chips, read
 * through `files` (`messageFiles`), and the answer a reply carries, the
 * ask's card at its head with its picks checked (`answeredParts`). Note that
 * the latest answer is stamped, and its card read, by the ask its whole
 * thread holds (`digest.answeredAsk`), since its ask may stand before the
 * tail the row carries; `read` is the messages `thread` was read from, the
 * row's tail, or the whole thread where a page read it.
 */
export function rowMessageParts(
  item: InboxRow,
  thread: readonly InboxThreadMessage[],
  links: RowMessageLinks,
  files: RowFiles,
  read: readonly InboxMessage[] = item.digest.tail,
): readonly { readonly message: InboxThreadMessage; readonly parts: MessageParts }[] {
  const { answeredAsk } = item.digest;
  const tail = read;
  const latest = tail.at(-1);
  const askedId = latest?.answers?.ask;

  const latestStamp =
    latest?.answers === undefined || answeredAsk === undefined
      ? undefined
      : sentStamp(latest.answers, answeredAsk);

  const answered = inboxAnsweredAsks(
    tail,
    askedId === undefined || answeredAsk === undefined
      ? undefined
      : new Map([[askedId, answeredAsk]]),
  );

  const card = { title: cardTitle(item.title), links };

  return thread.map((message) => {
    const stamp = message.id === latest?.id ? (latestStamp ?? message.stamp) : message.stamp;

    return {
      message,
      parts: {
        words: message.words,
        typed: message.typed,
        ...messageFiles(message, files.files, files.openElsewhere),
        pictureScope: files.scope,
        ...answeredParts({ stamp, values: message.values }, answered.get(message.id), card),
      },
    };
  });
}

/**
 * The ask a Manager's chat message carries while it waits on another member
 * than the reader, as the panel's chat stands it under the message
 * (`ChatMessageAsk`): its controls held still, nothing picked, and whom it
 * waits on (`HeldAsk`); none where it waits on the reader, whose thread's
 * box holds it, was answered, or asks nothing this build knows.
 */
export function heldChatAsk(
  row: InboxRow | undefined,
  readerId: string | undefined,
  links: RowMessageLinks,
  media: ((itemId: string) => HeldAskMedia) | undefined,
): ReactNode {
  if (row === undefined) return undefined;
  const ask = chatAskOf(rowItem(row), readerId);

  if (ask?.kind !== CHAT_ASK.OTHER) return undefined;
  const held = media?.(row.id);

  // Note that the options' media stands on the held card, read under the ask's own item, since the chat's message draws none of it.
  const doors: OptionMediaDoors | undefined =
    held === undefined
      ? undefined
      : {
          source: held.files.files.sourceOf,
          retry: held.files.files.retry,
          openPage: held.openPage,
          openLink: links.openLink,
          openVideoElsewhere: held.files.openElsewhere,
          repository: links.repository,
        };

  const card = (
    <HeldAskCard ask={ask.ask} title={cardTitle(row.title)} links={links} doors={doors} />
  );

  return (
    <HeldAsk
      card={held?.files.scope === undefined ? card : held.files.scope(card)}
      waiting={waitingOnWords(ask.waitsOn.name)}
    />
  );
}

/** What an answer that did not go is named by under its card, so each Retry says what it sends: its answer as its stamp would say it ("Chose Approve", "Done 3/3"), read by the open ask `asking` only where it answered that ask, then its words. */
function undeliveredWords(
  line: UndeliveredReply,
  asking: { readonly id: string | undefined; readonly ask: InboxKnownAsk },
): string {
  const answers = line.answers;

  const answered =
    answers === undefined
      ? undefined
      : sentStamp(answers, answers.ask === asking.id ? asking.ask : undefined).words;

  return [answered, line.text.trim()]
    .filter((words) => words !== undefined && words !== "")
    .join(" · ");
}

/** What the card of an ask answered by its own words says on the press that opens its thread, where those words are typed, as a feed card's reply press says it. */
export const REPLY_WORDS = `${INBOX_BOX_WORDS.REPLY_PLACEHOLDER}…`;

/**
 * An open ask that waits on the reader, as a chat stands its own card in
 * place (`OpenAskCard`): under the Manager's message that carries it, or in
 * the place of the call that posted it, answered there (Dean, Nov 27,
 * 2026). It is the thread's own box (`useThreadAnswer`), glanced at rather
 * than opened, so it settles no notice on sight, and its draft and sends are
 * the thread's one hold, as a feed card's box is. A decide of one pick is
 * answered by pressing its option, and a do by its Mark done or Couldn't do
 * it (`answersOnPress`); any other ask is filled in on the card and sent by
 * its Send, with what the thread's box holds beside it, and one answered by
 * its own words alone opens its thread, where they are typed. What a send
 * that did not go said stands under it. None once the ask no longer waits
 * on the reader.
 */
export function InPlaceAsk({
  listed,
  readerId,
  doors,
  onOpenThread,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly doors: OptionMediaDoors;
  readonly onOpenThread: () => void;
}): ReactNode {
  const answer = useThreadAnswer({ ...listed, glance: true }, readerId);
  const { draft } = useThreadDraft(answer);
  const undelivered = useUndeliveredShown(listed.item);
  const { item } = listed;
  const ask = openAsk(item);

  if (ask === undefined || chatAskOf(item, readerId)?.kind !== CHAT_ASK.READER) return null;
  const controls = controlsStand(item);

  const acts = answersOnPress(ask)
    ? []
    : controls
      ? [{ label: INBOX_BOX_WORDS.SEND, symbol: GLYPH.SEND, onPress: () => void answer.send() }]
      : [{ label: REPLY_WORDS, symbol: GLYPH.REPLY, onPress: onOpenThread }];

  return (
    <OpenAskCard
      glyph={ASK_GLYPH[ask.type]}
      title={cardTitle(item.title)}
      onOpen={onOpenThread}
      note={answer.note}
      replies={undelivered.lines.map((line) => (
        <UndeliveredAnswer
          key={line.key}
          words={undeliveredWords(line, { id: openAskOf(item.thread ?? [])?.message.id, ask })}
          line={{
            ...undeliveredLineOf(line, answer),
            // Note that Edit takes the reply back into the thread's box and opens the thread, where its note and pictures stand to be written again, which the card holds no field for.
            onEdit: () => {
              answer.editUndelivered(line.key);
              onOpenThread();
            },
          }}
        />
      ))}
    >
      {controls ? (
        <AskControls item={item} ask={ask} draft={draft} answer={answer} doors={doors} inPlace />
      ) : null}
      {acts.length === 0 ? null : <AskActs acts={acts} />}
    </OpenAskCard>
  );
}

/** What a held ask's options' media is read from: its item's files, and what opens a page an option names. */
export interface HeldAskMedia {
  readonly files: RowFiles;
  readonly openPage: OptionMediaDoors["openPage"];
}

/** A row's item, its thread as much as its digest carries, as a read of its ask takes it. */
export function rowItem(row: InboxRow): InboxItem {
  return { ...row, thread: inboxThreadOfRow(row.digest, undefined) };
}

/** A withdrawn or replaced ask on its own message, stepped back with nothing picked, as the panel's `HeldAsk`. */
export function HeldAskCard({
  ask,
  title,
  links,
  doors,
}: {
  readonly ask: InboxKnownAsk;
  readonly title: string;
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
  /** What its options' media is drawn from, as `SettledAskCard` takes it. */
  readonly doors?: OptionMediaDoors | undefined;
}) {
  return (
    <SteppedBack>
      <SettledAskCard
        ask={ask}
        draft={EMPTY_INBOX_DRAFT}
        title={title}
        links={links}
        doors={doors}
      />
    </SteppedBack>
  );
}

/** How a flow finds a feed card's box, apart from the thread page's own. */
const CARD_TEST_IDS = {
  field: "feed-card-composer-field",
  add: "feed-card-composer-attach",
} as const;

/** A notice's empty Send, as the panel's reads Got it. */
const GOT_IT_SEND = { label: INBOX_BOX_WORDS.GOT_IT, symbol: GLYPH.CHECK } as const;

/**
 * The box under a thread: the agent's own composer, as the panel's thread
 * box is its agent box (`inbox-answer-box.tsx`), writing to the thread's
 * agent and reading off it what the agent's page reads (`useAgentBox`): the
 * + menu's Machine › and MCP servers, and Dictate before Send. Left out:
 * Stop, since an empty Send here settles a notice, as the panel leaves it out
 * of its thread box; the agent's dock and queue, since a thread is no
 * transcript; and the model chip, which stands on the agent's own page
 * alone, so a reply's pill holds the +, the field, and Dictate or Send. Its
 * line asks for a note while an ask's controls stand over it and a reply
 * otherwise, Send lit once an answer is picked; docked in a compact window,
 * or at a split view column's foot.
 * A notice waiting on the reader's nod, where opening did not settle it,
 * reads Got it on the empty box's Send, as the panel's Send does, which
 * settles it without messaging its agent, with Undo; a word or a picture
 * makes it Send again.
 * Its + attaches pictures from Photos, as the panel's box attaches files,
 * held on the thread's draft until a send carries them, each standing as
 * its marker's pill in the words, as an agent's composer stands it, and an
 * `@` offers what the thread's task can mention, a pick standing as its
 * pill (`usePillField`), a `/` its task's skills, pictures dropped on it and
 * a long paste kept on the draft as an agent's composer keeps them, a
 * Manager's thread leaving out Machine › and the servers, and holds the panel's "Send as a new thread to" the
 * thread's agent, which turns the next send into a new thread's first
 * message, its line asking to start one. Its head, inside the same glass
 * over the field, holds the open ask's controls (`OpenAskControls`), as the
 * panel's box holds them as its body, stepping aside while an `@` offers its
 * list so the list stands alone over the field, and under them what the
 * last send, the picker, or a bound said, right over the words it is about.
 * The head scrolls in place past a share of the window (`BarHead`), so a
 * long ask leaves the thread over it in reach. On an Inbox feed card it
 * stands at the card's foot (`ComposerInCard`), the same box.
 */
export function ThreadComposer({
  item,
  answer,
  agentName,
  inColumn,
  inCard,
  place,
  doors,
  replies,
}: {
  readonly item: InboxItem;
  /** What the open ask's option media is opened and drawn by. */
  readonly doors: OptionMediaDoors;
  /** The workspace and task the thread stands in, whose agents, tasks, people and pages an `@` offers. */
  readonly place: {
    readonly workspaceId: string;
    readonly taskId: string | undefined;
    /** The repository the thread's holder works on, whose files a thread on no task offers, as a Manager's own page does. */
    readonly repository: string | null;
  };
  readonly answer: ThreadAnswer;
  /** The thread's agent's name, which the new thread's switch names. */
  readonly agentName: string;
  /** Whether it stands at a SwiftUI column's foot, a split view's detail, rather than docked over the screen. */
  readonly inColumn?: boolean | undefined;
  /** Whether it stands at an Inbox feed card's foot, inside the feed's SwiftUI list, rather than docked over the screen. */
  readonly inCard?: boolean | undefined;
  /** The reader's replies that did not go, standing in its head over the ask, where the page over it draws none of them, as a Manager's chat thread draws no Inbox reply. */
  readonly replies?: ReactNode | undefined;
}) {
  const { onDraft, note: sendNote, sendTyped, asNew, setAsNew } = answer;
  // Note that the box reads its draft itself, so a key typed in it draws the box again and never the page around it.
  const { draft, answerReady, nods } = useThreadDraft(answer);
  const [pictureNote, setPictureNote] = useState<string | undefined>(undefined);
  // How many picks and drops are still being read, while a send would go without their pictures.
  const [reads, setReads] = useState(0);
  // What the composer reads off the thread's agent, read as the agent's page reads it, so the two stand alike.
  const box = useAgentBox(item.agentId, useFollowedAgent(item.agentId));
  // Note that a thread whose agent is archived keeps its field, Unarchive standing in its head over it, as the panel's thread box says it.
  const onUnarchive = useUnarchive(item.agentId, useShownAgent(item.agentId));

  // Note that the pictures picked are named and bounded against the draft as it stands when the picker answers, since a refused send may have put words and pictures back while it stood open.
  const take = (picked: Awaited<ReturnType<typeof pickPictures>>) => {
    if (picked.length === 0) return;
    let note: string | undefined;
    onDraft((now) => {
      const taken = takePictures(now.attachments, picked);
      note = taken.note;

      return { ...now, attachments: [...now.attachments, ...taken.files] };
    });
    setPictureNote(note);
  };

  // Note that the pictures being read hold Send until they land on the draft, as a comment's box holds it, so a send never goes without them and leaves them on the next draft.
  const reading = <T,>(read: Promise<T>): Promise<T> => {
    setReads((count) => count + 1);

    return read.finally(() => setReads((count) => count - 1));
  };

  const attach = () => {
    reading(pickPictures(draft.attachments.length))
      .then(take)
      // Note that a picker that did not open says so in the box's head, as a refusal does, rather than leaving the press unanswered.
      .catch((cause: unknown) => {
        console.error("The photo picker did not open.", cause);
        setPictureNote(PICKER_FAILED);
      });
  };

  // Note that pictures dropped on the box, on an iPad, are taken as the picker's are, as an agent's composer takes them.
  const drop = (uris: readonly string[], unreadable: number) => {
    reading(dropPictures(uris, unreadable))
      .then(take)
      .catch((cause: unknown) => console.error("The dropped pictures were not read.", cause));
  };

  // Note that a long paste is held as a text file on the thread's draft, as an agent's composer holds one, so the field takes it out of its words.
  const pasteText = (words: string): boolean => {
    const file = takePastedText(draft.attachments, words);

    if (file === undefined) return false;
    setPictureNote(undefined);
    onDraft((now) => ({ ...now, attachments: [...now.attachments, file] }));

    return true;
  };

  const detach = (name: string) => {
    setPictureNote(undefined);
    onDraft((now) => ({
      ...now,
      attachments: now.attachments.filter((file) => file.name !== name),
    }));
  };

  // The files the draft holds, by the names their markers name, each a pill in the words.
  const pictures = useMemo(() => attachedFiles(draft.attachments), [draft.attachments]);
  const onNote = (note: string) => onDraft((now) => ({ ...now, note }));
  const pillField = usePillField(draft.note, onNote, { attached: pictures, detach });
  const dictated = useDictation(draft.note, onNote);
  // Note that one pick holds the newest refusal, the picker's, a send's, a dictation's, or a chip's, so an older one never hides why the last act did not go, as on the agent's page.
  const said = useNewestNote([pictureNote, sendNote, dictated.note, ...box.notes]);

  // Note that a `/` offers the skills of the thread's task's repository, as an agent's composer offers them, and a thread on no task, a Manager's, offers none, as the Manager's own box offers none.
  const skills = useSkillOffer(
    draft.note,
    onNote,
    place.taskId === undefined ? undefined : { taskId: place.taskId },
  );

  // Note that the thread's own agent, whom the reply goes to, is left out of what an `@` offers, as on its own page, and the list steps aside while a `/` offers its skills.
  const offered = useMentionOffer({ ...place, agentId: item.agentId }, pillField.mentions);
  const mentions = skills === undefined ? offered : undefined;

  // Note that the ask's controls step aside while an `@` offers its list, so the list stands alone over the field, as the agent page's capsules do, and come back as they were once a pick closes it.
  // Note that they step aside too while the box starts a new thread, since nothing picked there goes with it, and come back as they were.
  const asks = mentions === undefined && skills === undefined && controlsStand(item) && !asNew;

  // Note that the box's head holds the open ask's controls or what an `@` offers, then the newest refusal, right over the field.
  const head =
    !asks &&
    onUnarchive === undefined &&
    skills === undefined &&
    mentions === undefined &&
    said === undefined &&
    replies === undefined ? undefined : (
      <>
        {replies}
        {onUnarchive === undefined ? null : <ArchivedNote onUnarchive={onUnarchive} />}
        {asks ? <OpenAskControls item={item} answer={answer} draft={draft} doors={doors} /> : null}
        {skills === undefined ? null : (
          <SkillSuggestions skills={skills.skills} empty={skills.empty} onPick={skills.pick} />
        )}
        {mentions === undefined ? null : (
          <MentionSuggestions
            groups={mentions.groups}
            empty={mentions.empty}
            crumb={mentions.crumb}
            onPick={mentions.pick}
          />
        )}
        {said === undefined ? null : <AskNote words={said} />}
      </>
    );

  const placeholder = asNew
    ? INBOX_BOX_WORDS.NEW_THREAD_PLACEHOLDER
    : controlsStand(item)
      ? INBOX_BOX_WORDS.NOTE_PLACEHOLDER
      : INBOX_BOX_WORDS.REPLY_PLACEHOLDER;

  const props = {
    placeholder,
    words: draft.note,
    onWords: onNote,
    pills: pillField.pills,
    // Note that a new thread starts from words alone, so no picked answer lights Send for one.
    sendable: !asNew && (answerReady || nods) && reads === 0,
    onSend: (typed: string) => reads === 0 && sendTyped(typed),
    sendAs: nods ? GOT_IT_SEND : undefined,
    // Note that what a send that did not go said stands in the box's head with the pictures, beside the words it put back, as a comment's reply says it.
    head,
    dictation: dictated.dictation,
    onDropPictures: drop,
    onLongPaste: pasteText,
    addMenu: {
      actions: [{ ...ATTACH_PHOTOS, onPress: attach }],
      // Note that a Manager's thread, on no task, offers no Machine › or servers, as the Manager's own thread box leaves out what acts on the Manager rather than on a reply.
      submenus: place.taskId === undefined ? [] : box.submenus,
      switches: [
        {
          label: `${INBOX_BOX_WORDS.SEND_AS_NEW} ${agentName}`,
          on: asNew,
          onPress: () => setAsNew(!asNew),
        },
      ],
    },
  };

  // Note that a card's box goes by names of its own, since many cards stand beside a thread's page on an iPad.
  if (inCard) return <ComposerInCard {...props} testIds={CARD_TEST_IDS} />;

  if (inColumn) return <ComposerFoot {...props} />;

  return <Composer {...props} />;
}

/** What the thread's ⋯ menu acts through: its read mark, Remind me's times, and its link copied. */
export interface ThreadMenuDoors {
  readonly onMark: (unread: boolean) => void;
  readonly remind: BarMenu;
  readonly onCopyLink: () => void;
}

/**
 * The thread's ⋯ menu, as the panel's row menu offers an item's acts
 * (`inbox-item-actions.tsx`): Copy link; Mark as read or unread, whichever
 * its mark is not; Resolve while it stands open; and Remind me's times, on
 * any thread, open or settled, as a submenu last, since a bar's menu holds
 * its submenus after its acts. A new thread with the agent stays the box's
 * own, under its +.
 */
export function threadMenu(item: InboxItem, answer: ThreadAnswer, doors: ThreadMenuDoors): BarMenu {
  const unread = isUnread(item);

  const resolve =
    item.status === INBOX_STATUS.OPEN
      ? [{ label: RESOLVE, symbol: GLYPH.RESOLVED, onPress: answer.resolve } as const]
      : [];

  return {
    ...THREAD_MORE,
    choices: [],
    actions: [
      {
        label: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
        symbol: GLYPH.LINK,
        onPress: doors.onCopyLink,
      },
      {
        label: unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
        symbol: unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
        onPress: () => doors.onMark(!unread),
      },
      ...resolve,
    ],
    submenus: [doors.remind],
  };
}

/**
 * A thread's main acts as a wide window's detail bar stands them, in the
 * place of Mail's Reply and Trash: its read mark, whichever the thread's is
 * not, Remind me's times as a menu, and Resolve, dimmed once the thread is settled so the bar
 * keeps its shape. The rest stay in ⋯ (`menuWithout`); a compact window's
 * stack keeps every act in ⋯.
 */
export function threadActs(
  item: InboxItem,
  answer: ThreadAnswer,
  doors: ThreadMenuDoors,
): readonly BarFootItem[] {
  const unread = isUnread(item);

  return [
    {
      label: unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
      symbol: unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
      onPress: () => doors.onMark(!unread),
    },
    doors.remind,
    {
      label: RESOLVE,
      symbol: GLYPH.RESOLVED,
      disabled: item.status !== INBOX_STATUS.OPEN,
      onPress: answer.resolve,
    },
  ];
}

/** A thread's acts while none is picked, dimmed rather than gone, as Mail's bar stands over No Message Selected. */
export const NO_THREAD_ACTS: readonly BarAction[] = [
  {
    label: INBOX_READ_MARK.UNREAD,
    symbol: GLYPH.MARK_UNREAD,
    disabled: true,
    onPress: () => undefined,
  },
  { ...REMIND_ME, disabled: true, onPress: () => undefined },
  { label: RESOLVE, symbol: GLYPH.RESOLVED, disabled: true, onPress: () => undefined },
];

/** What a reply that did not go says under its words and offers, Retry where it can go as it stands. */
export function undeliveredLineOf(
  line: UndeliveredReply,
  answer: Pick<ThreadAnswer, "retryUndelivered" | "editUndelivered" | "deleteUndelivered">,
): UndeliveredLine {
  const { key } = line;
  const lost = filesLost(line);

  return {
    why: lost ? UNDELIVERED_FILES_LOST : line.why,
    newThread: line.startsThread === true,
    onRetry: lost ? undefined : () => answer.retryUndelivered(key),
    onEdit: () => answer.editUndelivered(key),
    onDelete: () => answer.deleteUndelivered(key),
  };
}

/** What a message's reply that did not go says and offers (`undeliveredLineOf`); none for a message that went. */
export function undeliveredOf(
  line: UndeliveredReply | undefined,
  answer: Pick<ThreadAnswer, "retryUndelivered" | "editUndelivered" | "deleteUndelivered">,
): UndeliveredLine | undefined {
  return line === undefined ? undefined : undeliveredLineOf(line, answer);
}
