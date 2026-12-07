import { PRODUCT_KEY_SURFACE } from "@repo/features/analytics";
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
  ARCHIVED_SEND_LABEL,
  ASK_GLYPH,
  AskActs,
  type AskStep,
  archivedChip,
  type BarAction,
  type BarFootItem,
  type BarMenu,
  Card,
  CHOICE_MEDIA,
  type Choice,
  ChoiceList,
  type ChoiceMedia,
  Composer,
  ComposerFoot,
  ComposerInCard,
  composerHead,
  DockChips,
  GLYPH,
  HeldAsk,
  type MessageParts,
  OpenAskCard,
  type PictureRef,
  ResolvableAsk,
  StepList,
  SteppedBack,
  type ThreadAsking,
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
import { useComposerPills } from "../use-composer-pills.js";
import { useDictation } from "../use-dictation.js";
import { REMIND_ME } from "./inbox-remind.js";

const THREAD_MORE = { label: "More", symbol: GLYPH.MORE } as const;

const ATTACH_PHOTOS = { label: "Photos", symbol: GLYPH.ATTACH } as const;

const FIELD_KIND = {
  [INBOX_FIELD.TEXT]: ANSWER_FIELD.TEXT,
  [INBOX_FIELD.NUMBER]: ANSWER_FIELD.NUMBER,
  [INBOX_FIELD.SELECT]: ANSWER_FIELD.SELECT,
  [INBOX_FIELD.BOOLEAN]: ANSWER_FIELD.BOOLEAN,
} as const satisfies Record<(typeof INBOX_FIELD)[keyof typeof INBOX_FIELD], AnswerFieldKind>;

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

function cardChoice(option: InboxOption, doors: OptionMediaDoors): Choice {
  const media = knownOptionMedia(option).map((piece) => cardMedia(piece, doors));

  return { label: option.label, detail: option.detail, media };
}

function stepOf(step: string, at: number): AskStep {
  const { say, fences } = stepParts(step);

  return { words: say === "" ? unnamedStep(at) : say, code: fences.map((fence) => fence.code) };
}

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

export function openAskFiles(item: InboxItem) {
  const ask = openAsk(item);

  if (ask?.type !== INBOX_ASK.DECIDE) return [];

  return ask.options.flatMap((option) =>
    knownOptionMedia(option).flatMap((piece) =>
      piece.type === INBOX_OPTION_MEDIA.FILE ? [piece] : [],
    ),
  );
}

function askFileKind(mediaType: string) {
  if (isVideoType(mediaType)) return INBOX_MEDIA.VIDEO;

  return isAudioType(mediaType) ? INBOX_MEDIA.AUDIO : INBOX_MEDIA.PICTURE;
}

export function openAskMedia(item: InboxItem) {
  return openAskFiles(item).map((file) => ({
    kind: askFileKind(file.mediaType),
    attachmentId: file.attachmentId,
    name: "",
    mediaType: file.mediaType,
  }));
}

function openAsk(item: InboxItem) {
  if (item.status !== INBOX_STATUS.OPEN) return undefined;
  const asking = openAskOf(item.thread ?? []);

  return asking === undefined || !knownAsk(asking.ask) ? undefined : asking.ask;
}

function controlsStand(item: InboxItem): boolean {
  const ask = openAsk(item);

  return ask !== undefined && (ask.type !== INBOX_ASK.ANSWER || ask.fields !== undefined);
}

function OpenAskControls({
  item,
  answer,
  draft,
  doors,
}: {
  readonly item: InboxItem;
  readonly answer: ThreadAnswer;
  readonly draft: InboxDraft;
  readonly doors: OptionMediaDoors;
}): ReactNode {
  const ask = openAsk(item);

  if (ask === undefined || !controlsStand(item)) return null;

  return (
    <ResolvableAsk
      head={{
        glyph: ASK_GLYPH[ask.type],
        words: askHeadWords(ask, ask.type === INBOX_ASK.DO ? shownTicks(ask, draft) : undefined),
      }}
      resolve={{ label: RESOLVE, onPress: answer.resolve }}
    >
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

function ThreadAskCard({
  item,
  answer,
  doors,
}: {
  readonly item: InboxItem;
  readonly answer: ThreadAnswer;
  readonly doors: OptionMediaDoors;
}): ReactNode {
  const { draft } = useThreadDraft(answer);

  return <OpenAskControls item={item} answer={answer} draft={draft} doors={doors} />;
}

export function threadAskHead(item: InboxItem): ThreadAsking["head"] | undefined {
  const ask = openAsk(item);

  if (ask === undefined || !controlsStand(item)) return undefined;

  return { glyph: ASK_GLYPH[ask.type], words: askHeadWords(ask, undefined) };
}

export function threadAsking(
  item: InboxItem,
  answer: ThreadAnswer,
  doors: OptionMediaDoors,
): ThreadAsking | undefined {
  const asking = openAskOf(item.thread ?? []);
  const head = threadAskHead(item);

  if (asking === undefined || head === undefined || answer.asNew) return undefined;

  return {
    messageId: asking.message.id,
    head,
    card: <ThreadAskCard item={item} answer={answer} doors={doors} />,
  };
}

export function ThreadAskInChat({
  listed,
  readerId,
  doors,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly doors: OptionMediaDoors;
}): ReactNode {
  const answer = useThreadAnswer({ ...listed, glance: true }, readerId);

  if (!controlsStand(listed.item) || answer.asNew) return null;

  return (
    <Card>
      <ThreadAskCard item={listed.item} answer={answer} doors={doors} />
    </Card>
  );
}

function answersOnPress(ask: InboxKnownAsk): boolean {
  if (ask.type === INBOX_ASK.DO) return true;

  return ask.type === INBOX_ASK.DECIDE && ask.multiple !== true && !optionsCarryMedia(ask);
}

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
        title={inPlace && ask.multiple === true ? askHeadWords(ask, undefined) : undefined}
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

function SettledAskCard({
  ask,
  draft,
  title,
  links,
  doors,
}: {
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
  readonly title: string;
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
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

interface AnsweredParts {
  readonly answered: ThreadMessage["answered"];
  readonly stamp: ThreadMessage["stamp"];
  readonly values: ThreadMessage["values"];
}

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

export type RowMessageLinks = Pick<OptionMediaDoors, "repository" | "openLink">;

export interface RowFiles {
  readonly files: ThreadFiles;
  readonly openElsewhere: () => void;
  readonly scope?: ((drawn: ReactNode) => ReactNode) | undefined;
}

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

export const REPLY_WORDS = `${INBOX_BOX_WORDS.REPLY_PLACEHOLDER}…`;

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

export interface HeldAskMedia {
  readonly files: RowFiles;
  readonly openPage: OptionMediaDoors["openPage"];
}

export function rowItem(row: InboxRow): InboxItem {
  return { ...row, thread: inboxThreadOfRow(row.digest, undefined) };
}

export function HeldAskCard({
  ask,
  title,
  links,
  doors,
}: {
  readonly ask: InboxKnownAsk;
  readonly title: string;
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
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

const CARD_TEST_IDS = {
  field: "feed-card-composer-field",
  add: "feed-card-composer-attach",
} as const;

const GOT_IT_SEND = { label: INBOX_BOX_WORDS.GOT_IT, symbol: GLYPH.CHECK } as const;

export function ThreadComposer({
  item,
  answer,
  agentName,
  inColumn,
  inCard,
  askInThread,
  place,
  doors,
  replies,
}: {
  readonly item: InboxItem;
  readonly doors: OptionMediaDoors;
  readonly place: {
    readonly workspaceId: string;
    readonly taskId: string | undefined;
    readonly repository: string | null;
  };
  readonly answer: ThreadAnswer;
  readonly agentName: string;
  readonly inColumn?: boolean | undefined;
  readonly inCard?: boolean | undefined;
  readonly askInThread?: boolean | undefined;
  readonly replies?: ReactNode | undefined;
}) {
  const { onDraft, note: sendNote, sendTyped, asNew, setAsNew } = answer;
  const { draft, answerReady, nods } = useThreadDraft(answer);
  const [pictureNote, setPictureNote] = useState<string | undefined>(undefined);
  const [reads, setReads] = useState(0);
  const box = useAgentBox(item.agentId, useFollowedAgent(item.agentId));
  const onUnarchive = useUnarchive(item.agentId, useShownAgent(item.agentId));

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

  const reading = <T,>(read: Promise<T>): Promise<T> => {
    setReads((count) => count + 1);

    return read.finally(() => setReads((count) => count - 1));
  };

  const attach = () => {
    reading(pickPictures(draft.attachments.length))
      .then(take)
      .catch((cause: unknown) => {
        console.error("The photo picker did not open.", cause);
        setPictureNote(PICKER_FAILED);
      });
  };

  const drop = (uris: readonly string[], unreadable: number) => {
    reading(dropPictures(uris, unreadable))
      .then(take)
      .catch((cause: unknown) => console.error("The dropped pictures were not read.", cause));
  };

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

  const pictures = useMemo(() => attachedFiles(draft.attachments), [draft.attachments]);
  const onNote = (note: string) => onDraft((now) => ({ ...now, note }));
  const dictated = useDictation(draft.note, onNote);
  const said = useNewestNote([pictureNote, sendNote, dictated.note, ...box.notes]);

  const pills = useComposerPills(
    { words: draft.note, onWords: onNote, pictures: { attached: pictures, detach } },
    { ...place, agentId: item.agentId },
    place.taskId === undefined ? undefined : { taskId: place.taskId },
    PRODUCT_KEY_SURFACE.INBOX_ASK,
  );

  const asks = askInThread !== true && controlsStand(item) && !asNew;

  const head = composerHead({
    lead: replies,
    controls: asks ? (
      <OpenAskControls item={item} answer={answer} draft={draft} doors={doors} />
    ) : undefined,
    note: said,
  });

  const placeholder = asNew
    ? INBOX_BOX_WORDS.NEW_THREAD_PLACEHOLDER
    : controlsStand(item)
      ? INBOX_BOX_WORDS.NOTE_PLACEHOLDER
      : INBOX_BOX_WORDS.REPLY_PLACEHOLDER;

  const props = {
    placeholder,
    words: draft.note,
    onWords: onNote,
    pills,
    sendable: !asNew && (answerReady || nods) && reads === 0,
    onSend: (typed: string) =>
      reads === 0 &&
      (onUnarchive === undefined || nods
        ? sendTyped(typed)
        : onUnarchive().then((took) => took && sendTyped(typed))),
    sendAs: nods ? GOT_IT_SEND : undefined,
    sendLabel: onUnarchive === undefined ? undefined : ARCHIVED_SEND_LABEL,
    head,
    above:
      onUnarchive === undefined ? undefined : <DockChips chips={[archivedChip(onUnarchive)]} />,
    dictation: dictated.dictation,
    onDropPictures: drop,
    onLongPaste: pasteText,
    addMenu: {
      actions: [{ ...ATTACH_PHOTOS, onPress: attach }],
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

  if (inCard) return <ComposerInCard {...props} testIds={CARD_TEST_IDS} />;

  if (inColumn) return <ComposerFoot {...props} />;

  return <Composer {...props} />;
}

export interface ThreadMenuDoors {
  readonly onMark: (unread: boolean) => void;
  readonly remind: BarMenu;
  readonly onCopyLink: () => void;
}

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

export function undeliveredOf(
  line: UndeliveredReply | undefined,
  answer: Pick<ThreadAnswer, "retryUndelivered" | "editUndelivered" | "deleteUndelivered">,
): UndeliveredLine | undefined {
  return line === undefined ? undefined : undeliveredLineOf(line, answer);
}
