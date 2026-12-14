import { PRODUCT_KEY_SURFACE } from "@repo/features/analytics";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { askHeadWords, INBOX_BOX_WORDS, RESOLVE } from "@repo/features/inbox-ask-words";
import { type InboxRow, inboxRowThread } from "@repo/features/inbox-digest";
import {
  doDecision,
  EMPTY_INBOX_DRAFT,
  type InboxDraft,
  picksNone,
  shownTicks,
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
  messageStamp,
  sentStamp,
} from "@repo/features/inbox-list-model";
import {
  type InboxShownAnswer,
  inboxAnsweredAsks,
  inboxAnsweredInWords,
  inboxAskCardFiles,
  inboxOpenAskFiles,
  inboxResolvedNoteAsks,
  shownSettledAnswer,
} from "@repo/features/inbox-settled-asks";
import {
  filesLost,
  UNDELIVERED_FILES_LOST,
  type UndeliveredReply,
} from "@repo/features/inbox-undelivered";
import {
  INBOX_ASK,
  type INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  type InboxOptionFile,
  NONE_OF_THESE,
  openAskOf,
  optionsCarryMedia,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskOf, chatSetAsideAsk } from "@repo/features/manager-chat-ask";
import type { PendingPicture } from "@repo/features/picture-chips";
import { storedTitle } from "@repo/features/plain-words";
import { setupThreadCard } from "@repo/features/setup-card-model";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  ANSWER_FIELD,
  type AnswerFieldKind,
  AnswerFields,
  ARCHIVED_SEND_LABEL,
  ASK_GLYPH,
  AskActs,
  archivedChip,
  type BarAction,
  type BarFootItem,
  type BarMenu,
  Card,
  CHOICE_LIST_LOOK,
  ChoiceList,
  type ChoiceListLook,
  Composer,
  ComposerFoot,
  ComposerInCard,
  cardChoice,
  cardFields,
  composerHead,
  DockChips,
  decideActs,
  doActs,
  GLYPH,
  HeldAsk,
  type MessageParts,
  OpenAskCard,
  type OptionMediaDoors,
  ResolvableAsk,
  SettledAskCard,
  StepList,
  SteppedBack,
  stepOf,
  type ThreadAsking,
  type ThreadMessage,
  UndeliveredReply as UndeliveredAnswer,
  type UndeliveredLine,
} from "@repo/ui-native";
import { Predicate } from "effect";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useAgentBox } from "../agents/agent-box.js";
import { useFollowedAgent, useShownAgent, useUnarchive } from "../agents/use-agent.js";
import type { AnswerEditing } from "../agents/use-agent-composer.js";
import { composerDraftSync } from "../composer-draft-sync.js";
import { messageFiles } from "../inbox/message-files.js";
import { SetupAskCard } from "../inbox/setup-cards.js";
import type { InboxThreadHeld, ThreadFiles } from "../inbox/use-inbox.js";
import {
  type ThreadAnswer,
  useThreadAnswer,
  useThreadDraft,
  useUndeliveredShown,
} from "../inbox/use-thread-answer.js";
import { useNewestNote } from "../newest-note.js";
import { useOpenLink } from "../open-link.js";
import {
  attachedFiles,
  dropPictures,
  PICKER_FAILED,
  type PickedPictures,
  pickPictures,
  takePastedText,
  takePictures,
  usePendingPictures,
} from "../use-attached-pictures.js";
import { useComposerPills } from "../use-composer-pills.js";
import { useDictation } from "../use-dictation.js";
import { LATER_MENU_HEAD } from "./inbox-remind.js";

const THREAD_MORE = { label: "More", symbol: GLYPH.MORE } as const;

const ATTACH_PHOTOS = { label: "Photos", symbol: GLYPH.ATTACH } as const;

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

function askFileKind(mediaType: string) {
  if (isVideoType(mediaType)) return INBOX_MEDIA.VIDEO;

  return isAudioType(mediaType) ? INBOX_MEDIA.AUDIO : INBOX_MEDIA.PICTURE;
}

function optionFilesMedia(files: readonly InboxOptionFile[]) {
  return files.map((file) => ({
    kind: askFileKind(file.mediaType),
    attachmentId: file.attachmentId,
    name: "",
    mediaType: file.mediaType,
  }));
}

export function openAskMedia(item: InboxItem) {
  return optionFilesMedia(inboxOpenAskFiles(item));
}

export function askCardMedia(item: InboxItem) {
  return optionFilesMedia(inboxAskCardFiles(item));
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
        title={item.title}
        ask={ask}
        draft={draft}
        onDraft={answer.onDraft}
        doors={doors}
        inPlace={undefined}
      />
    </ResolvableAsk>
  );
}

export type AskSeen = (ask: InboxKnownAsk, draft: InboxDraft) => InboxDraft;

function ThreadAskCard({
  item,
  answer,
  doors,
  seen,
}: {
  readonly item: InboxItem;
  readonly answer: ThreadAnswer;
  readonly doors: OptionMediaDoors;
  readonly seen: AskSeen | undefined;
}): ReactNode {
  const { draft: stored } = useThreadDraft(answer);
  const ask = openAsk(item);
  const draft = seen === undefined || ask === undefined ? stored : seen(ask, stored);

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
  seen?: AskSeen,
  forOther = false,
): ThreadAsking | undefined {
  const setup = setupThreadCard(item.thread ?? []);

  if (setup !== undefined)
    return {
      messageId: setup.messageId,
      head: { glyph: ASK_GLYPH[INBOX_ASK.SETUP], words: setup.ask.title },
      card: <SetupAskCard item={item} answer={forOther ? undefined : answer} />,
    };

  if (forOther) return undefined;

  const asking = openAskOf(item.thread ?? []);
  const head = threadAskHead(item);

  if (asking === undefined || head === undefined || answer.asNew) return undefined;

  return {
    messageId: asking.message.id,
    head,
    card: <ThreadAskCard item={item} answer={answer} doors={doors} seen={seen} />,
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
      <ThreadAskCard item={listed.item} answer={answer} doors={doors} seen={undefined} />
    </Card>
  );
}

function answersOnPress(ask: InboxKnownAsk): boolean {
  if (ask.type === INBOX_ASK.DO) return true;

  return ask.type === INBOX_ASK.DECIDE && ask.multiple !== true && !optionsCarryMedia(ask);
}

function AskControls({
  title,
  ask,
  draft,
  onDraft,
  doors,
  inPlace,
}: {
  readonly title: string;
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
  readonly onDraft: (draft: InboxDraft) => void;
  readonly doors: OptionMediaDoors | RowMessageLinks;
  readonly inPlace: Pick<ThreadAnswer, "send" | "sendAnswer"> | undefined;
}): ReactNode {
  const answer = inPlace !== undefined && answersOnPress(ask) ? inPlace : undefined;
  const sends = answer !== undefined;

  if (ask.type === INBOX_ASK.DECIDE) {
    const cards = optionsCarryMedia(ask);
    const recommended = recommendedLabels(ask);

    const pick = (choices: readonly string[]) =>
      answer === undefined
        ? onDraft(withPicks(draft, choices))
        : answer.sendAnswer(withPicks(EMPTY_INBOX_DRAFT, choices));

    const picks = sends ? [] : draft.choices;

    const rows = (
      <ChoiceList
        choices={ask.options.map((option) =>
          "source" in doors
            ? cardChoice(option, doors)
            : { label: option.label, detail: option.detail },
        )}
        recommended={recommended}
        picked={picks}
        multiple={ask.multiple === true}
        title={
          inPlace !== undefined && ask.multiple === true ? askHeadWords(ask, undefined) : undefined
        }
        look={inPlace !== undefined ? CHOICE_LIST_LOOK.BUTTONS : CHOICE_LIST_LOOK.ROWS}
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

    if (inPlace !== undefined || !decideButtons(ask)) return rows;

    return <AskActs rows={rows} acts={decideActs(ask, picks, pick)} />;
  }

  if (ask.type === INBOX_ASK.DO) {
    const press = (reply: typeof INBOX_REPLY.DONE | typeof INBOX_REPLY.NOT_DONE) =>
      answer === undefined
        ? onDraft(withDoPress(ask, draft, reply))
        : answer.send({ ...draft, press: reply });

    return (
      <StepList
        steps={ask.steps.length === 0 ? [{ words: title, code: [] }] : ask.steps.map(stepOf)}
        ticked={shownTicks(ask, draft)}
        onToggle={(at) => onDraft(withStep(ask, draft, at))}
        repository={doors.repository}
        onOpenLink={doors.openLink}
        acts={doActs(doDecision(ask, draft), press)}
      />
    );
  }

  if (ask.type === INBOX_ASK.SETUP || ask.fields === undefined) return null;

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

function AnswerEditControls({ answering }: { readonly answering: AnswerEditing }): ReactNode {
  const { ask } = answering.edit.answered;
  const { draft } = answering;
  const openLink = useOpenLink(answering.workspaceId);

  return (
    <ResolvableAsk
      head={{
        glyph: ASK_GLYPH[ask.type],
        words: askHeadWords(ask, ask.type === INBOX_ASK.DO ? shownTicks(ask, draft) : undefined),
      }}
      resolve={undefined}
    >
      <AskControls
        title={storedTitle(answering.title)}
        ask={ask}
        draft={draft}
        onDraft={answering.onDraft}
        doors={{ repository: answering.repository, openLink }}
        inPlace={undefined}
      />
    </ResolvableAsk>
  );
}

export function answerEditHead(answering: AnswerEditing | undefined): ReactNode | undefined {
  return answering === undefined ? undefined : <AnswerEditControls answering={answering} />;
}

interface AnsweredParts {
  readonly answered: ThreadMessage["answered"];
  readonly stamp: ThreadMessage["stamp"];
  readonly values: ThreadMessage["values"];
}

export function answeredParts(
  message: Pick<InboxThreadMessage, "stamp" | "values">,
  answered: InboxShownAnswer | undefined,
  card: {
    readonly title: string;
    readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
    readonly doors?: OptionMediaDoors | undefined;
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
          doors={card.doors}
          folded={answered.folded}
        />
      ),
    values: answered === undefined ? message.values : undefined,
    stamp:
      stamp === undefined || answered !== undefined
        ? undefined
        : { words: stamp.words, ahead: stamp.tone === ANSWER_TONE.AHEAD },
  };
}

export type RowMessageLinks = Pick<OptionMediaDoors, "repository" | "openLink">;

export interface RowFiles {
  readonly files: ThreadFiles;
  readonly openElsewhere: () => void;
  readonly openPage?: OptionMediaDoors["openPage"] | undefined;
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
      : messageStamp(latest.answers, answeredAsk);

  const askedBefore =
    askedId === undefined || answeredAsk === undefined
      ? undefined
      : new Map([[askedId, answeredAsk]]);

  const answered = inboxAnsweredAsks(tail, askedBefore);
  const inWords = inboxAnsweredInWords(tail, askedBefore);
  const resolvedNotes = inboxResolvedNoteAsks(rowItem(item, tail), tail);

  const doors: OptionMediaDoors | undefined =
    files.openPage === undefined
      ? undefined
      : {
          source: files.files.sourceOf,
          retry: files.files.retry,
          openPage: files.openPage,
          openLink: links.openLink,
          openVideoElsewhere: files.openElsewhere,
          repository: links.repository,
        };

  const card = { title: storedTitle(item.title), links, doors };

  return thread.map((message) => {
    const stamp = message.id === latest?.id ? (latestStamp ?? message.stamp) : message.stamp;

    const shownAnswer = shownSettledAnswer(
      answered.get(message.id),
      inWords.get(message.id),
      resolvedNotes.get(message.id),
    );

    return {
      message,
      parts: {
        words: message.words,
        typed: message.typed,
        ...messageFiles(message, files.files, files.openElsewhere),
        pictureScope: files.scope,
        ...answeredParts({ stamp, values: message.values }, shownAnswer, card),
      },
    };
  });
}

export function heldChatAsk(
  row: InboxRow | undefined,
  kept: readonly InboxMessage[] | undefined,
  readerId: string | undefined,
  links: RowMessageLinks,
  media: ((itemId: string) => HeldAskMedia) | undefined,
): ReactNode {
  if (row === undefined) return undefined;
  const ask = chatAskOf(rowItem(row), readerId);
  const forOther = ask?.kind === CHAT_ASK.OTHER;
  const shown = forOther ? ask.ask : chatSetAsideAsk(row, kept);

  if (shown === undefined) return undefined;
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

  const title = storedTitle(row.title);

  const card = forOther ? (
    <SettledAskCard
      ask={shown}
      draft={EMPTY_INBOX_DRAFT}
      title={title}
      links={links}
      doors={doors}
      look={CHOICE_LIST_LOOK.BUTTONS}
    />
  ) : (
    <HeldAskCard
      ask={shown}
      title={title}
      links={links}
      doors={doors}
      look={CHOICE_LIST_LOOK.BUTTONS}
    />
  );

  const scoped = held?.files.scope === undefined ? card : held.files.scope(card);

  return forOther ? <HeldAsk card={scoped} waiting={waitingOnWords(ask.waitsOn.name)} /> : scoped;
}

function undeliveredWords(
  line: UndeliveredReply,
  asking: { readonly id: string | undefined; readonly ask: InboxKnownAsk | undefined },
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

export function undeliveredItemWords(line: UndeliveredReply, item: InboxItem): string {
  return undeliveredWords(line, {
    id: openAskOf(item.thread ?? [])?.message.id,
    ask: openAsk(item),
  });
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
      title={storedTitle(item.title)}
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
        <AskControls
          title={item.title}
          ask={ask}
          draft={draft}
          onDraft={answer.onDraft}
          doors={doors}
          inPlace={answer}
        />
      ) : null}
      {acts.length === 0 ? null : <AskActs acts={acts} />}
    </OpenAskCard>
  );
}

export interface HeldAskMedia {
  readonly files: RowFiles;
  readonly openPage: OptionMediaDoors["openPage"];
}

export function rowItem(row: InboxRow, kept?: readonly InboxMessage[] | undefined): InboxItem {
  return { ...row, thread: inboxRowThread(row.digest, kept) };
}

export function HeldAskCard({
  ask,
  title,
  links,
  doors,
  look,
}: {
  readonly ask: InboxKnownAsk;
  readonly title: string;
  readonly links: Pick<OptionMediaDoors, "repository" | "openLink">;
  readonly doors?: OptionMediaDoors | undefined;
  readonly look?: ChoiceListLook | undefined;
}) {
  return (
    <SteppedBack>
      <SettledAskCard
        ask={ask}
        draft={EMPTY_INBOX_DRAFT}
        title={title}
        links={links}
        doors={doors}
        look={look}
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
  askInThread,
  forOther = false,
  inCard,
  place,
  doors,
  replies,
  sendable,
  onSend,
  allowNewThread = true,
  focusAsk,
  onFocusChange,
  testIds,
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
  readonly askInThread?: boolean | undefined;
  readonly forOther?: boolean | undefined;
  readonly inCard?: boolean | undefined;
  readonly replies?: ReactNode | undefined;
  readonly sendable?: boolean | undefined;
  readonly onSend?: ((typed: string) => boolean | Promise<boolean>) | undefined;
  readonly allowNewThread?: boolean | undefined;
  readonly focusAsk?: number | undefined;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly testIds?:
    | {
        readonly field: string;
        readonly add: string;
        readonly send?: string | undefined;
      }
    | undefined;
}) {
  const { onDraft, note: sendNote, sendTyped, asNew, setAsNew } = answer;
  const { draft, answerReady, nods } = useThreadDraft(answer);
  const [pictureNote, setPictureNote] = useState<string | undefined>(undefined);
  const [reads, setReads] = useState(0);
  const box = useAgentBox(item.agentId, useFollowedAgent(item.agentId));
  const onUnarchive = useUnarchive(item.agentId, useShownAgent(item.agentId));

  const reservations = usePendingPictures(answer.itemId);
  const heldNames = useRef<readonly string[]>([]);

  useEffect(() => {
    heldNames.current = draft.attachments.map((file) => file.name);
  }, [draft.attachments]);

  const reserve = (count: number, addresses?: readonly (string | undefined)[]) =>
    reservations.reserve(heldNames.current, count, addresses);

  const take = (picked: PickedPictures, reserved: readonly PendingPicture[]) => {
    const still = new Set(reservations.waiting().map(({ id }) => id));

    const named = reserved.flatMap(({ id, name }, index) =>
      still.has(id) ? [{ name, picture: picked[index] }] : [],
    );

    let note: string | undefined;

    if (named.length > 0) {
      onDraft((now) => {
        const taken = takePictures(now.attachments, named);
        note = taken.note;

        return { ...now, attachments: [...now.attachments, ...taken.files] };
      });
    }

    reservations.settle(reserved.map(({ id }) => id));
    setPictureNote(note);
  };

  const reading = <T,>(read: Promise<T>): Promise<T> => {
    setReads((count) => count + 1);

    return read.finally(() => setReads((count) => count - 1));
  };

  const attach = () => {
    let reserved: readonly PendingPicture[] = [];

    reading(
      pickPictures(draft.attachments.length + reservations.waiting().length, (uris) => {
        reserved = reserve(uris.length, uris);
      }),
    )
      .then((picked) => take(picked, reserved))
      .catch((cause: unknown) => {
        reservations.settle(reserved.map(({ id }) => id));
        console.error("The photo picker did not open.", cause);
        setPictureNote(PICKER_FAILED);
      });
  };

  const drop = (uris: readonly string[], unreadable: number) => {
    const reserved = reserve(uris.length + unreadable, uris);

    reading(dropPictures(uris, unreadable))
      .then((picked) => take(picked, reserved))
      .catch((cause: unknown) => {
        reservations.settle(reserved.map(({ id }) => id));
        console.error("The dropped pictures were not read.", cause);
      });
  };

  const pasteText = (words: string): boolean => {
    const file = takePastedText(draft.attachments, words);

    if (file === undefined) return false;
    setPictureNote(undefined);
    onDraft((now) => ({ ...now, attachments: [...now.attachments, file] }));

    return true;
  };

  const detach = (id: string) => {
    reservations.settle([id]);
    setPictureNote(undefined);
    onDraft((now) => ({
      ...now,
      attachments: now.attachments.filter((file) => file.name !== id),
    }));
  };

  const pictures = useMemo(() => attachedFiles(draft.attachments), [draft.attachments]);
  const onNote = (note: string) => onDraft((now) => ({ ...now, note }));
  const dictated = useDictation(draft.note, onNote);
  const said = useNewestNote([pictureNote, sendNote, dictated.note, ...box.notes]);

  const pills = useComposerPills(
    {
      words: draft.note,
      onWords: onNote,
      pictures: { attached: pictures, pending: reservations.pending, detach },
    },
    { ...place, agentId: item.agentId },
    place.taskId !== undefined
      ? { taskId: place.taskId }
      : place.repository === null
        ? { workspaceId: place.workspaceId }
        : { workspaceId: place.workspaceId, repository: place.repository },
    PRODUCT_KEY_SURFACE.INBOX_ASK,
    undefined,
    () => composerDraftSync.flushInboxDraft(item.id),
  );

  const startsNew = allowNewThread && asNew;
  const asks = askInThread !== true && !forOther && controlsStand(item) && !startsNew;

  const head = composerHead({
    lead: replies,
    controls: asks ? (
      <OpenAskControls item={item} answer={answer} draft={draft} doors={doors} />
    ) : undefined,
    note: said,
  });

  const placeholder = startsNew
    ? INBOX_BOX_WORDS.NEW_THREAD_PLACEHOLDER
    : !forOther && controlsStand(item)
      ? INBOX_BOX_WORDS.NOTE_PLACEHOLDER
      : INBOX_BOX_WORDS.REPLY_PLACEHOLDER;

  const composerPills =
    onFocusChange === undefined
      ? pills
      : {
          ...pills,
          onFocusChange: (focused: boolean) => {
            pills.onFocusChange?.(focused);
            onFocusChange(focused);
          },
        };

  const sendWith = startsNew || onSend === undefined ? sendTyped : onSend;

  const props = {
    placeholder,
    words: draft.note,
    onWords: onNote,
    pills: composerPills,
    sendable: !startsNew && (sendable ?? (answerReady || nods)) && reads === 0,
    onSend: (typed: string) =>
      reads === 0 &&
      (onUnarchive === undefined || nods
        ? sendWith(typed)
        : onUnarchive().then((took) => took && sendWith(typed))),
    sendAs: nods ? GOT_IT_SEND : undefined,
    sendLabel: onUnarchive === undefined ? undefined : ARCHIVED_SEND_LABEL,
    head,
    above:
      onUnarchive === undefined ? undefined : <DockChips chips={[archivedChip(onUnarchive)]} />,
    dictation: dictated.dictation,
    onDropPictures: drop,
    onLongPaste: pasteText,
    focusAsk,
    addMenu: {
      actions: [{ ...ATTACH_PHOTOS, onPress: attach }],
      submenus: place.taskId === undefined ? [] : box.submenus,
      switches: allowNewThread
        ? [
            {
              label: `${INBOX_BOX_WORDS.SEND_AS_NEW} ${agentName}`,
              on: asNew,
              onPress: () => setAsNew(!asNew),
            },
          ]
        : [],
    },
  };

  if (inCard) return <ComposerInCard {...props} testIds={testIds ?? CARD_TEST_IDS} />;

  if (inColumn) return <ComposerFoot {...props} testIds={testIds} />;

  return <Composer {...props} testIds={testIds} />;
}

export interface ThreadMenuDoors {
  readonly onMark: (unread: boolean) => void;
  readonly later: BarMenu;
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
    submenus: [doors.later],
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
    doors.later,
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
  { ...LATER_MENU_HEAD, disabled: true, onPress: () => undefined },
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
