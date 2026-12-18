import { runsGoal } from "@repo/features/agent-goal-model";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import {
  pausedWords,
  QUEUE_DELETE_QUESTION,
  QUEUE_LEFT_WORDS,
  QUEUE_REFUSED_WORDS,
} from "@repo/features/agent-queue-words";
import {
  messageFailureWords,
  messageRefusalWords,
  NOT_HEARD_BACK,
  STOP_FAILED,
  STOP_NOTHING_YET,
} from "@repo/features/agent-refusal-words";
import { editSendAsk } from "@repo/features/agent-rewind-model";
import { teammateStarter } from "@repo/features/agent-starter";
import { agentAtWork, offersStop, queuedMayGoNow, turnUnderWay } from "@repo/features/agent-status";
import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  type ManagerChatSending,
  type SendingMessage,
} from "@repo/features/agent-view";
import {
  AGENT_KIND,
  type AgentAttachment,
  type AgentQueueChange,
  type AgentStatus,
  inlineAttachmentsOf,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { PRODUCT_KEY_SURFACE } from "@repo/features/analytics";
import type { ComposerDraftClear } from "@repo/features/composer-draft-clear";
import type { AgentDraftPlace } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import type { DraftEnd, InboxDraft } from "@repo/features/inbox-draft";
import { type AnswerEdit, answerEdited, answerEditSaves } from "@repo/features/inbox-settled-asks";
import { chiefWordsLaid } from "@repo/features/ios-chief-ask-link";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { agentName } from "@repo/features/model-label";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import {
  QUEUE_EDIT_SEND,
  type QueueEditSend,
  queueEditChange,
  queueEditLeft,
} from "@repo/features/queue-edit-model";
import { letRefusedLineGo } from "@repo/features/refused-line-unsend";
import { SLASH_COMMAND } from "@repo/features/slash-command";
import { ACT_KIND } from "@repo/host/acts";
import type { AppTranscript } from "@repo/host/app-state";
import {
  type FollowedAgent,
  selectAppSettingsView,
  selectInboxReader,
  selectManagerChat,
} from "@repo/host/app-state-reads";
import { AGENT_ENTER } from "@repo/settings";
import {
  BUZZ,
  buzz,
  type ComposerPills,
  type ComposerSaving,
  type ComposerSend,
  type QueuedLine,
  type SaidPicture,
  sentPictures,
  wordsHandedBack,
} from "@repo/ui-native";
import { sentLineId } from "@repo/wire/host-ids";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { composerDraftSync } from "../composer-draft-sync.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { donateManagerSuggestion } from "../share-suggestion.js";
import { type HeldPicture, heldPictureOf, useAttachedPictures } from "../use-attached-pictures.js";
import { useComposerPills } from "../use-composer-pills.js";
import { useKnownPictureThumbnails } from "../use-pictures.js";
import { ranTypedCommand, type SkillCommands } from "../use-skill-offer.js";
import { useWrite } from "../use-write.js";
import { useChiefAskLaid } from "./chief-ask.js";
import {
  clearSentAgentDraft,
  keepDraft,
  keepPictures,
  keptDraft,
  keptPictures,
  subscribeRemoteAgentDraft,
} from "./composer-drafts.js";

const PLACEHOLDER = "Send a follow-up";

interface Sent {
  readonly id: string;
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
}

const heldSends = sentPictures<Sent>();

export function useHeldSendsSignOut(signedIn: boolean): void {
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      heldSends.clear();
    }

    wasSignedIn.current = signedIn;
  }, [signedIn]);
}

export function heldFiles(lineId: string): readonly AgentAttachment[] {
  return heldSends.get(lineId)?.pictures.map(({ file }) => file) ?? [];
}

export function undeliveredWhole(line: SendingMessage): boolean {
  const files = (line.files ?? []).length;

  return files === 0 || heldSends.get(line.id)?.pictures.length === files;
}

export interface UndeliveredActs {
  readonly retry: (lineId: string) => void;
  readonly edit: (lineId: string) => void;
  readonly drop: (lineId: string) => void;
}

function queueRefusalWords(change: AgentQueueChange["change"], failure: AgentCallFailure): string {
  const words = QUEUE_REFUSED_WORDS[change] ?? messageFailureWords(failure);

  return failure === AGENT_CALL_FAILURE.NOT_FOUND ? `${words} ${QUEUE_LEFT_WORDS}` : words;
}

export interface AgentComposer {
  readonly placeholder: string;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly sendable: boolean;
  readonly sendHeld: boolean;
  readonly send: ComposerSend;
  readonly sendQueues: boolean;
  readonly attach: (() => void) | undefined;
  readonly attachCamera: (() => void) | undefined;
  readonly attachFiles: (() => void) | undefined;
  readonly dropPictures: ((uris: readonly string[], unreadable: number) => void) | undefined;
  readonly pasteText: ((words: string) => boolean) | undefined;
  readonly stop: (() => void) | undefined;
  readonly stopping: boolean;
  readonly queued: readonly QueuedLine[];
  readonly paused: string | undefined;
  readonly steer: ((id: string) => void) | undefined;
  readonly remove: ((id: string) => void) | undefined;
  readonly removing: QueuedDeleteAsk;
  readonly move: ((from: number, to: number) => void) | undefined;
  readonly resume: (() => void) | undefined;
  readonly edit: ((id: string) => void) | undefined;
  readonly cancelEdit: ((id: string) => void) | undefined;
  readonly saving: ComposerSaving | undefined;
  readonly note: string | undefined;
  readonly pills: ComposerPills;
  readonly editMessage: (line: MessageEdit) => void;
  readonly answering: AnswerEditing | undefined;
  readonly cancelMessageEdit: (() => void) | undefined;
  readonly sendingEdit: QueuedDeleteAsk;
  readonly focusAsk: number;
  readonly undelivered: UndeliveredActs;
  readonly carry: DraftEnd;
}

interface MessageEdit {
  readonly messageId: string;
  readonly words: string;
  readonly files?: ReadonlySet<string> | undefined;
  readonly pictures?: ReadonlyMap<string, SaidPicture> | undefined;
  readonly cuts: boolean;
  readonly takes: string | undefined;
  readonly answer?: { readonly edit: AnswerEdit; readonly title: string } | undefined;
}

export interface AnswerEditing {
  readonly edit: AnswerEdit;
  readonly title: string;
  readonly workspaceId: string | undefined;
  readonly repository: string | null;
  readonly draft: InboxDraft;
  readonly onDraft: (draft: InboxDraft) => void;
}

interface Rewriting {
  readonly line: MessageEdit;
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
  readonly draft?: InboxDraft | undefined;
}

interface QueuedDeleteAsk {
  readonly title: string;
  readonly message: string;
  readonly act: string;
  readonly presented: boolean;
  readonly onAct: () => void;
  readonly onDismiss: () => void;
}

interface EditStash {
  readonly id: string;
  readonly session: number;
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
}

export function useAgentComposer(
  agentId: string,
  agent: FollowedAgent | undefined,
  transcript: AppTranscript | undefined,
  status: AgentStatus | undefined,
  onMessage?: (taken: Promise<boolean>) => void,
  thread?: string | undefined,
  draftAs: string | undefined = thread,
  openModels?: (() => void) | undefined,
): AgentComposer {
  const acts = useHostActs();
  const write = useWrite();

  const { data: enterQueues = false } = useQuery({
    ...appStateQuery,
    select: (state) => selectAppSettingsView(state)?.agentEnter === AGENT_ENTER.QUEUE,
  });

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const [words, setWords] = useState(() => keptDraft(agentId, draftAs)?.words ?? "");

  const [editing, setEditing] = useState<EditStash | undefined>(undefined);
  const [rewriting, setRewriting] = useState<Rewriting | undefined>(undefined);
  const [askingEdit, setAskingEdit] = useState(false);
  const [focusAsk, setFocusAsk] = useState(0);
  const ownWords = editing?.words ?? rewriting?.words ?? words;

  useEffect(() => {
    keepDraft(
      agentId,
      draftAs,
      ownWords === "" ? undefined : { words: ownWords, laidFor: undefined },
    );
  }, [agentId, draftAs, ownWords]);

  const [note, setNote] = useState<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<string | undefined>(undefined);
  const editingNow = useRef<EditStash | undefined>(undefined);
  const rewritingNow = useRef<Rewriting | undefined>(undefined);
  const sessions = useRef(0);
  const [settling, setSettling] = useState<string | undefined>(undefined);
  const [seenEdited, setSeenEdited] = useState(false);

  useEffect(() => {
    editingNow.current = editing;
  }, [editing]);

  useEffect(() => {
    rewritingNow.current = rewriting;
  }, [rewriting]);

  const workspaceId = agent?.workspaceId;
  const agentTaskId = agent?.taskId ?? null;

  const agentPlace = useMemo(
    (): AgentDraftPlace => ({
      kind: COMPOSER_DRAFT_PLACE.AGENT,
      taskId: agentTaskId,
      agentId,
      ...(draftAs === undefined ? undefined : { thread: draftAs }),
    }),
    [agentTaskId, agentId, draftAs],
  );

  const ownWordsNow = useRef(words);

  useEffect(() => {
    ownWordsNow.current = words;
  }, [words]);

  const noteOwnDraft = useCallback(
    (nextWords: string) => {
      ownWordsNow.current = nextWords;

      if (
        workspaceId === undefined ||
        editingNow.current !== undefined ||
        rewritingNow.current !== undefined
      ) {
        return;
      }

      composerDraftSync.noteAgentDraft(
        workspaceId,
        agentPlace,
        nextWords,
        keptPictures(agentId, draftAs).map((picture) => picture.file),
      );
    },
    [workspaceId, agentPlace, agentId, draftAs],
  );

  useEffect(() => () => composerDraftSync.flushAgentDraft(agentId, draftAs), [agentId, draftAs]);

  const stashed = editing ?? rewriting;

  const pictures = useAttachedPictures(setNote, undefined, undefined, {
    held: keptPictures(agentId, draftAs),
    keep: (held) => {
      const was = keptPictures(agentId, draftAs);
      const now = stashed?.pictures ?? held;
      keepPictures(agentId, draftAs, now);

      const moved =
        was.length !== now.length || was.some((picture, at) => picture.file !== now[at]?.file);

      if (stashed === undefined && moved) noteOwnDraft(ownWordsNow.current);
    },
  });

  const replacePictures = useEffectEvent((remote: readonly HeldPicture[]) =>
    pictures.replace(remote),
  );

  useEffect(
    () =>
      subscribeRemoteAgentDraft(agentId, draftAs, (remoteWords, remotePictures) => {
        if (editingNow.current === undefined && rewritingNow.current === undefined) {
          setWords(remoteWords);

          if (remotePictures !== undefined) replacePictures(remotePictures);

          return;
        }

        const laid = <Stash extends EditStash | Rewriting>(stash: Stash | undefined) =>
          stash === undefined
            ? stash
            : { ...stash, words: remoteWords, pictures: remotePictures ?? stash.pictures };

        setEditing(laid);
        setRewriting(laid);
      }),
    [agentId, draftAs],
  );

  const ownDraftShown = editing === undefined && rewriting === undefined;

  useChiefAskLaid(
    agentId,
    thread === undefined && ownDraftShown,
    (ask) => {
      const asked = ask.words;

      if (asked !== undefined) {
        setWords((typed) => {
          const next = chiefWordsLaid(typed, asked);
          noteOwnDraft(next);

          return next;
        });
      }

      const typedOut = (ask.pasted ?? []).filter((words) => !pictures.pasteText(words));

      if (typedOut.length > 0) {
        setWords((typed) => {
          const next = typedOut.reduce(chiefWordsLaid, typed);
          noteOwnDraft(next);

          return next;
        });
      }

      if (ask.pictures !== undefined && ask.pictures.length > 0) pictures.drop(ask.pictures, 0);

      if (ask.read !== undefined) pictures.adopt(ask.read);
    },
    () => setFocusAsk((count) => count + 1),
  );

  const [stopping, setStopping] = useState(false);
  const writing = status !== undefined && agentAtWork(status);
  const standing = status === undefined ? undefined : { status, stoppable: agent?.stoppable };
  const steers = standing !== undefined && turnUnderWay(standing);

  const queuedGoes =
    status !== undefined &&
    queuedMayGoNow({
      status,
      turnId: agent?.turnId ?? null,
      boot: transcript?.word?.boot?.phase,
      read: transcript?.word !== undefined || transcript?.failure !== undefined,
    });

  const manager = agent?.kind === AGENT_KIND.MANAGER;
  const reachesQueue = agent?.runtime !== undefined && !manager;

  const sendQueues = writing && enterQueues && reachesQueue;

  const chat = thread !== undefined || manager;

  const chatSelect = useMemo(() => selectManagerChat(agentId), [agentId]);
  const { data: chatHeld } = useQuery({ ...appStateQuery, select: chatSelect });
  const chatSending = chatHeld?.rows?.sending;
  const taskId = agent?.taskId ?? undefined;

  const [clearing, setClearing] = useState(false);
  const editingLine = editing !== undefined || rewriting !== undefined;
  const teammate = teammateStarter(agent?.startedBy, readerId) !== undefined;

  const session =
    thread === undefined && !chat && agent?.runtime !== undefined && !teammate && !editingLine;

  const reachesModel = openModels !== undefined && !editingLine;
  const reachesGoal = runsGoal(agent?.runtime) && session;

  const commands = useMemo(
    (): SkillCommands => ({
      reach: { model: reachesModel, session, goal: reachesGoal },
      onRun: (name) => {
        if (name === SLASH_COMMAND.MODEL) return openModels?.();

        if (name !== SLASH_COMMAND.CLEAR && name !== SLASH_COMMAND.NEW) return;
        setNote(undefined);
        setClearing(true);
        write(() => acts[ACT_KIND.AGENTS_CLEAR]({ agentId }).finally(() => setClearing(false)), {
          went: BUZZ.SUCCESS,
          refused: (answer) =>
            "failure" in answer ? messageFailureWords(answer.failure) : undefined,
          unanswered: messageFailureWords(AGENT_CALL_FAILURE.UNANSWERED),
          inPlace: setNote,
        });
      },
    }),
    [reachesModel, session, reachesGoal, openModels, write, acts, agentId],
  );

  const onOwnWords = useCallback(
    (typed: string) => {
      setWords(typed);
      noteOwnDraft(typed);
    },
    [noteOwnDraft],
  );

  const keptThumbnails = useKnownPictureThumbnails(
    PICTURE_OWNER.AGENT,
    agentId,
    rewriting?.line.pictures,
  );

  const pills = useComposerPills(
    {
      words,
      onWords: onOwnWords,
      pictures,
      keptFiles: rewriting?.line.files,
      keptThumbnails,
    },
    {
      workspaceId: agent?.workspaceId,
      taskId,
      agentId,
      repository: agent?.repository,
      apps: true,
      servers: true,
    },
    taskId !== undefined
      ? { taskId }
      : agent === undefined
        ? undefined
        : agent.repository === null
          ? { workspaceId: agent.workspaceId }
          : { workspaceId: agent.workspaceId, repository: agent.repository },
    thread === undefined ? PRODUCT_KEY_SURFACE.AGENT : PRODUCT_KEY_SURFACE.THREAD_REPLY,
    commands,
    () => composerDraftSync.flushAgentDraft(agentId, draftAs),
  );

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const drawn = transcript?.sending;

  const drawnNow = useRef<{ readonly lines: readonly SendingMessage[] | undefined } | undefined>(
    undefined,
  );

  useEffect(() => {
    if (transcript === undefined) return;
    drawnNow.current = { lines: drawn };
    heldSends.drawn(agentId, drawn ?? []);
  }, [agentId, transcript, drawn]);

  useEffect(() => () => heldSends.left(agentId), [agentId]);

  const letGo = (lineId: string) => {
    const now = mounted.current ? drawnNow.current : undefined;
    heldSends.letGo(agentId, lineId, now === undefined ? undefined : (now.lines ?? []));
  };

  useEffect(() => {
    if (!writing) setStopping(false);
  }, [writing]);

  const handBack = (sent: Sent, refusal: string | undefined) => {
    setNote(refusal);

    if (editingNow.current !== undefined) {
      return setEditing((stash) =>
        stash === undefined
          ? stash
          : {
              ...stash,
              words: wordsHandedBack(sent.words, stash.words),
              pictures: [...sent.pictures, ...stash.pictures],
            },
      );
    }

    setWords((typed) => {
      const next = wordsHandedBack(sent.words, typed);
      noteOwnDraft(next);

      return next;
    });
    pictures.putBack(sent.pictures);
  };

  const send = (typed: string): boolean => {
    if (editing !== undefined) return sendEdit(QUEUE_EDIT_SEND.SAVE, typed);

    if (clearing) return false;

    if (rewriting === undefined && ranTypedCommand(typed, commands)) return true;

    if (rewriting !== undefined) {
      if (rewriting.line.cuts && typed.trim() !== "") {
        setAskingEdit(true);

        return false;
      }

      return sendRewritten(rewriting, typed);
    }

    const text = typed.trim();

    if (pictures.refusal !== undefined) {
      setNote(pictures.refusal);
      buzz(BUZZ.ERROR);

      return false;
    }

    if (pictures.reading) return false;

    const held = pictures.take();

    if (text === "" && held.length === 0) return false;

    const attachments =
      held.length === 0 ? undefined : { attachments: held.map(({ file }) => file) };

    const sent: Sent = { id: randomUUID(), words: text, pictures: held };
    setNote(undefined);

    clearSentAgentDraft(agentId, draftAs);
    const clearsDraft = composerDraftSync.clearAgentDraftOnSend(agentPlace);

    const saying = {
      inPlace: (words: string) => handBack(sent, words),
      went: BUZZ.LIGHT,
    } as const;

    if (chat) {
      sendChat(sent, attachments?.attachments, clearsDraft);

      return true;
    }

    if (sendQueues) {
      const change = {
        change: QUEUE_CHANGE.ADD,
        id: sent.id,
        text,
        ...attachments,
        clearsDraft,
      } as const;

      write(() => acts[ACT_KIND.AGENTS_QUEUE]({ agentId, change }), {
        ...saying,
        refused: (answer) =>
          "failure" in answer ? queueRefusalWords(change.change, answer.failure) : undefined,
        unanswered: queueRefusalWords(change.change, AGENT_CALL_FAILURE.UNANSWERED),
      });

      return true;
    }

    heldSends.set(sentLineId(sent.id), sent);

    const message = acts[ACT_KIND.AGENTS_MESSAGE]({
      agentId,
      text,
      clientKey: sent.id,
      ...attachments,
      steers,
      clearsDraft,
      ...(taskId === undefined ? undefined : { taskId: taskId }),
    });

    onMessage?.(
      message.then(
        (answer) => !("failure" in answer),
        () => false,
      ),
    );
    write(() => message, {
      ...saying,
      inPlace: (words: string) => {
        if (mounted.current) setNote(words);
      },
      done: () => letGo(sentLineId(sent.id)),
      refused: (answer) =>
        "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
      unanswered: NOT_HEARD_BACK,
    });

    return true;
  };

  const donateSentManager = () => {
    if (agent === undefined || agent.kind !== AGENT_KIND.MANAGER) return;
    donateManagerSuggestion({
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      name: agentName(agent),
      face: agent.face,
    });
  };

  const sendChat = (
    sent: Sent,
    attachments: readonly AgentAttachment[] | undefined,
    clearsDraft?: ComposerDraftClear,
  ) => {
    heldSends.set(sent.id, sent);
    void write(
      () =>
        acts[ACT_KIND.AGENTS_CHAT_SEND]({
          agentId,
          text: sent.words,
          clientKey: sent.id,
          ...(attachments === undefined ? undefined : { attachments: [...attachments] }),
          ...(thread === undefined ? undefined : { threadRoot: thread }),
          ...(clearsDraft === undefined ? undefined : { clearsDraft }),
        }),
      {
        went: BUZZ.LIGHT,
        inPlace: (refusal: string) => {
          if (mounted.current) setNote(refusal);
        },
        done: () => heldSends.delete(sent.id),
        refused: (answer) =>
          "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
        unanswered: NOT_HEARD_BACK,
      },
    ).then((went) => {
      if (went) donateSentManager();
    });
  };

  const giveBackRewritten = (stash: Rewriting) => {
    pictures.take();
    pictures.putBack(stash.pictures);
    setWords(stash.words);
    setRewriting(undefined);
  };

  const saveChatEdit = (stash: Rewriting, text: string): boolean => {
    giveBackRewritten(stash);
    setNote(undefined);

    const { answer } = stash.line;

    const answers =
      answer === undefined || stash.draft === undefined
        ? undefined
        : answerEdited(answer.edit, stash.draft, text);

    if (answers === undefined && (text === "" || text === stash.line.words.trim())) return true;

    write(
      () =>
        acts[ACT_KIND.AGENTS_CHAT_EDIT]({
          agentId,
          messageId: stash.line.messageId,
          text,
          ...(answers === undefined ? undefined : { answers }),
          clientKey: randomUUID(),
        }),
      {
        went: BUZZ.SUCCESS,
        inPlace: (refusal: string) => {
          if (mounted.current) setNote(refusal);
        },
        refused: (answer) =>
          "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
        unanswered: NOT_HEARD_BACK,
      },
    );

    return true;
  };

  const sendRewritten = (stash: Rewriting, typed: string): boolean => {
    const text = typed.trim();

    if (text === "" && stash.line.answer === undefined) return false;

    const { answer } = stash.line;

    if (
      answer !== undefined &&
      stash.draft !== undefined &&
      !answerEditSaves(answer.edit, stash.draft, text)
    )
      return false;

    if (chat) return saveChatEdit(stash, text);

    const held = pictures.take();

    const attachments =
      held.length === 0 ? undefined : { attachments: held.map(({ file }) => file) };

    const sent: Sent = { id: randomUUID(), words: text, pictures: held };
    setNote(undefined);

    giveBackRewritten(stash);

    heldSends.set(sentLineId(sent.id), sent);
    write(
      () =>
        acts[ACT_KIND.AGENTS_MESSAGE]({
          agentId,
          text,
          clientKey: sent.id,
          ...attachments,
          steers: false,
          rewinds: { messageId: stash.line.messageId },
          ...(taskId === undefined ? undefined : { taskId }),
        }),
      {
        went: BUZZ.LIGHT,
        inPlace: (refusal: string) => {
          if (mounted.current) setNote(refusal);
        },
        done: () => letGo(sentLineId(sent.id)),
        refused: (answer) =>
          "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
        unanswered: NOT_HEARD_BACK,
      },
    );

    return true;
  };

  const unsent = (unsend: Promise<unknown>, sent: Sent, edits: boolean) =>
    letRefusedLineGo(unsend, edits, () => {
      if (mounted.current) handBack(sent, undefined);
    });

  const refusedLine = (lineId: string): SendingMessage | undefined =>
    transcript?.sending?.find((line) => line.id === lineId && line.refused !== undefined);

  const refusedChat = (clientKey: string): ManagerChatSending | undefined =>
    chatSending?.find((line) => line.clientKey === clientKey && line.refused !== undefined);

  const retryChat = (clientKey: string) => {
    const line = refusedChat(clientKey);

    if (line === undefined) return;
    setNote(undefined);
    void write(
      () =>
        acts[ACT_KIND.AGENTS_CHAT_SEND]({
          agentId,
          text: line.text,
          clientKey,
          ...(line.attachments === undefined ? undefined : { attachments: line.attachments }),
          ...(line.threadRoot === undefined ? undefined : { threadRoot: line.threadRoot }),
          ...(line.clearsDraft === undefined ? undefined : { clearsDraft: line.clearsDraft }),
          retry: true,
        }),
      {
        went: BUZZ.LIGHT,
        inPlace: (refusal: string) => {
          if (mounted.current) setNote(refusal);
        },
        done: () => heldSends.delete(clientKey),
        refused: (answer) =>
          "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
        unanswered: NOT_HEARD_BACK,
      },
    ).then((went) => {
      if (went) donateSentManager();
    });
  };

  const unsendChat = (clientKey: string, edits: boolean) => {
    const line = refusedChat(clientKey);

    if (line === undefined) return;
    const held = heldSends.get(clientKey);
    heldSends.delete(clientKey);

    const sent: Sent = {
      id: clientKey,
      words: held?.words ?? line.text,
      pictures: held?.pictures ?? inlineAttachmentsOf(line.attachments ?? []).map(heldPictureOf),
    };

    unsent(acts[ACT_KIND.AGENTS_CHAT_UNSEND]({ agentId, clientKey }), sent, edits);
  };

  const retryLine = (lineId: string) => {
    if (chat) return retryChat(lineId);
    const line = refusedLine(lineId);

    if (line === undefined || !undeliveredWhole(line)) return;
    const files = heldFiles(lineId);
    setNote(undefined);
    write(
      () =>
        acts[ACT_KIND.AGENTS_MESSAGE]({
          agentId,
          text: line.text,
          clientKey: line.clientKey,
          ...(files.length === 0 ? undefined : { attachments: files }),
          steers: line.rewinds === undefined && steers,
          ...(line.rewinds === undefined
            ? undefined
            : {
                rewinds: {
                  messageId: line.rewinds,
                  ...(line.restoresFiles === true ? { restoreFiles: true } : undefined),
                },
              }),
          ...(taskId === undefined ? undefined : { taskId }),
          ...(line.clearsDraft === undefined ? undefined : { clearsDraft: line.clearsDraft }),
        }),
      {
        went: BUZZ.LIGHT,
        inPlace: (refusal: string) => {
          if (mounted.current) setNote(refusal);
        },
        done: () => letGo(lineId),
        refused: (answer) =>
          "failure" in answer ? messageRefusalWords(answer, agent, readerId) : undefined,
        unanswered: NOT_HEARD_BACK,
      },
    );
  };

  const editLine = (lineId: string) => {
    if (chat) return unsendChat(lineId, true);
    const line = refusedLine(lineId);

    if (line === undefined) return;
    const held = heldSends.get(lineId);
    letGo(lineId);
    unsent(
      acts[ACT_KIND.AGENTS_UNSEND]({ agentId, lineId }),
      { id: line.clientKey, words: held?.words ?? line.text, pictures: held?.pictures ?? [] },
      true,
    );
  };

  const dropLine = (lineId: string) => {
    if (chat) return unsendChat(lineId, false);
    const line = refusedLine(lineId);

    if (line === undefined) return;
    const held = heldSends.get(lineId);
    letGo(lineId);
    unsent(
      acts[ACT_KIND.AGENTS_UNSEND]({ agentId, lineId }),
      { id: line.clientKey, words: held?.words ?? line.text, pictures: held?.pictures ?? [] },
      false,
    );
  };

  const ownDraft = (): { readonly words: string; readonly pictures: readonly HeldPicture[] } => {
    const attached = pictures.take();
    const kept = editing ?? rewriting;

    return kept === undefined
      ? { words, pictures: attached }
      : { words: kept.words, pictures: kept.pictures };
  };

  const editMessage = (line: MessageEdit) => {
    if (editing !== undefined) {
      void change({ change: QUEUE_CHANGE.HOLD, messageId: editing.id, held: false });
      setEditing(undefined);
    }

    setRewriting({ line, ...ownDraft(), draft: line.answer?.edit.answered.draft });
    setWords(line.words);
    setNote(undefined);
    setFocusAsk((count) => count + 1);
  };

  const editAsk = editSendAsk(rewriting?.line.takes, false, rewriting?.line.cuts ?? true);

  const stop = () => {
    setStopping(true);
    setNote(undefined);
    write(
      () =>
        acts[ACT_KIND.AGENTS_STOP]({ agentId }).then((answer) => {
          if (!("failure" in answer) && agentAtWork(answer.agent.status)) {
            setStopping(false);
            setNote(STOP_NOTHING_YET);
          }

          return answer;
        }),
      {
        refused: (answer) => ("failure" in answer ? STOP_FAILED : undefined),
        unanswered: STOP_FAILED,
        inPlace: (words) => {
          setStopping(false);
          setNote(words);
        },
      },
    );
  };

  const change = (next: AgentQueueChange): Promise<boolean> => {
    setNote(undefined);

    return write(() => acts[ACT_KIND.AGENTS_QUEUE]({ agentId, change: next }), {
      refused: (answer) =>
        "failure" in answer ? queueRefusalWords(next.change, answer.failure) : undefined,
      unanswered: queueRefusalWords(next.change, AGENT_CALL_FAILURE.UNANSWERED),
      inPlace: setNote,
    });
  };

  const queue = manager ? undefined : transcript?.word?.queue;
  const held = queue?.messages ?? [];

  const paused =
    queue?.paused === undefined || queue.paused.because === QUEUE_PAUSE.BOOT_FAILED
      ? undefined
      : queue.paused;

  const deletingListed = deleting !== undefined && held.some((message) => message.id === deleting);

  useEffect(() => {
    if (deleting !== undefined && !deletingListed) setDeleting(undefined);
  }, [deleting, deletingListed]);

  const move = (from: number, to: number) => {
    const order = held.map((message) => message.id);
    const [taken] = order.splice(from, 1);

    if (taken === undefined) return;
    order.splice(to, 0, taken);
    void change({ change: QUEUE_CHANGE.REORDER, order });
  };

  const editedListed = editing !== undefined && held.some((message) => message.id === editing.id);

  useEffect(() => {
    if (editing === undefined) return setSeenEdited(false);

    if (editedListed) return setSeenEdited(true);
    const stash = { id: editing.id, text: editing.words, attachments: [] };

    if (queueEditLeft(stash, seenEdited, editedListed, settling)) setEditing(undefined);
  }, [editing, editedListed, seenEdited, settling]);

  const giveBack = (stash: EditStash) => {
    pictures.take();
    pictures.putBack(stash.pictures);
    setWords(stash.words);
    setEditing(undefined);
  };

  const cancelEditOf = (stash: EditStash) => {
    void change({ change: QUEUE_CHANGE.HOLD, messageId: stash.id, held: false });
    giveBack(stash);
  };

  const edit = (id: string) => {
    const message = held.find((each) => each.id === id);

    if (message === undefined || (message.files ?? []).length > 0) return;

    if (editing !== undefined)
      void change({ change: QUEUE_CHANGE.HOLD, messageId: editing.id, held: false });

    sessions.current += 1;
    const session = sessions.current;

    const stash: EditStash =
      editing === undefined ? { id, session, ...ownDraft() } : { ...editing, id, session };

    setRewriting(undefined);
    setEditing(stash);
    setWords(message.text);
    void change({ change: QUEUE_CHANGE.HOLD, messageId: id, held: true }).then((went) => {
      const now = editingNow.current;

      if (!went && now?.session === session) giveBack(now);
    });
  };

  const sendEdit = (way: QueueEditSend, typed: string): boolean => {
    if (editing === undefined) return false;
    const stash = editing;
    const next = queueEditChange(way, stash.id, { text: typed, attachments: pictures.files ?? [] });

    if (next === undefined) {
      cancelEditOf(stash);

      return true;
    }

    setSettling(stash.id);
    void change(next).then((went) => {
      setSettling((was) => (was === stash.id ? undefined : was));

      const now = editingNow.current;

      if (now?.session !== stash.session) return;

      if (went) giveBack(now);
      else setWords((typedSince) => wordsHandedBack(typed, typedSince));
    });

    return true;
  };

  const queued: readonly QueuedLine[] = held.map((message) => ({
    id: message.id,
    words:
      message.text === ""
        ? (message.files ?? []).map((file) => file.name).join(", ")
        : message.text,
    editing: message.id === editing?.id || message.editing === true,
    editable: (message.files ?? []).length === 0,
  }));

  const takesFiles = !(chat && rewriting !== undefined);

  const own = editing === undefined && rewriting === undefined;
  const holdsOwn = words !== "" || pictures.files !== undefined;

  const carry: DraftEnd = {
    room: () => own && !holdsOwn,
    take: () => {
      if (!own || !holdsOwn) return undefined;
      const held = pictures.take();
      setWords("");
      clearSentAgentDraft(agentId, draftAs);

      if (workspaceId !== undefined) composerDraftSync.clearAgentDraft(workspaceId, agentPlace);

      return { words, files: held.map((picture) => picture.file) };
    },
    lay: (draft) => {
      setWords(draft.words);
      noteOwnDraft(draft.words);
      pictures.putBack(draft.files.map(heldPictureOf));
    },
  };

  return {
    placeholder: thread === undefined ? PLACEHOLDER : CHAT_THREAD_WORDS.BOX,
    sendQueues,
    words,
    onWords: (typed) => {
      setWords(typed);
      noteOwnDraft(typed);
      setNote(undefined);
    },
    sendable: (pictures.files !== undefined || rewriting?.line.answer !== undefined) && !clearing,
    sendHeld:
      rewriting?.line.answer !== undefined &&
      rewriting.draft !== undefined &&
      !answerEditSaves(rewriting.line.answer.edit, rewriting.draft, words.trim()),
    send,
    attach: takesFiles ? pictures.attach : undefined,
    attachCamera: takesFiles ? pictures.attachCamera : undefined,
    attachFiles: takesFiles ? pictures.attachFiles : undefined,
    dropPictures: takesFiles ? pictures.drop : undefined,
    pasteText: takesFiles ? pictures.pasteText : undefined,
    stop:
      !manager && standing !== undefined && offersStop(standing) && thread === undefined
        ? stop
        : undefined,
    stopping,
    queued,
    paused: paused === undefined ? undefined : pausedWords(paused),
    steer:
      reachesQueue && queuedGoes
        ? (messageId) => void change({ change: QUEUE_CHANGE.STEER, messageId })
        : undefined,
    remove: reachesQueue ? setDeleting : undefined,
    removing: {
      title: QUEUE_DELETE_QUESTION.TITLE,
      message: QUEUE_DELETE_QUESTION.BODY,
      act: QUEUE_DELETE_QUESTION.VERB,
      presented: deletingListed,
      onAct: () => {
        setDeleting(undefined);

        if (deleting !== undefined && deletingListed)
          void change({ change: QUEUE_CHANGE.DELETE, messageId: deleting });
      },
      onDismiss: () => setDeleting(undefined),
    },
    move: reachesQueue && held.length > 1 ? move : undefined,
    resume:
      reachesQueue && paused !== undefined
        ? () => void change({ change: QUEUE_CHANGE.RESUME })
        : undefined,
    edit: reachesQueue ? edit : undefined,
    cancelEdit: reachesQueue
      ? (id) => {
          if (editing?.id === id) return cancelEditOf(editing);
          void change({ change: QUEUE_CHANGE.HOLD, messageId: id, held: false });
        }
      : undefined,
    saving:
      editing === undefined
        ? undefined
        : {
            onSave: (typed) => sendEdit(QUEUE_EDIT_SEND.SAVE, typed),
            onSteer: queuedGoes ? (typed) => sendEdit(QUEUE_EDIT_SEND.STEER, typed) : undefined,
          },
    note,
    pills,
    editMessage,
    answering:
      rewriting?.line.answer === undefined || rewriting.draft === undefined
        ? undefined
        : {
            ...rewriting.line.answer,
            workspaceId: agent?.workspaceId,
            repository: agent?.repository ?? null,
            draft: rewriting.draft,
            onDraft: (draft) =>
              setRewriting((now) => (now === undefined ? now : { ...now, draft })),
          },
    cancelMessageEdit: rewriting === undefined ? undefined : () => giveBackRewritten(rewriting),
    sendingEdit: {
      title: editAsk.title,
      message: editAsk.body,
      act: editAsk.verb,
      presented: askingEdit && rewriting !== undefined,
      onAct: () => {
        setAskingEdit(false);
        const field = pills.field.current;

        if (rewriting === undefined || field === null) return;
        const stash = rewriting;
        void field.take().then((taken) => {
          if (!sendRewritten(stash, taken.words)) taken.giveBack();
        });
      },
      onDismiss: () => setAskingEdit(false),
    },
    focusAsk,
    carry,
    undelivered: { retry: retryLine, edit: editLine, drop: dropLine },
  };
}
