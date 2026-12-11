import type {
  AgentChatSendParams,
  AgentInboxMessageParams,
  AgentMessageParams,
} from "@repo/features/agent-view";
import { type AgentSummary, inlineAttachmentsOf } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { inboxAskingThread, inboxRowOf } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT, type InboxDraft, inboxThreadSend } from "@repo/features/inbox-draft";
import { awaitsNod, readersItem } from "@repo/features/inbox-list-model";
import { INBOX_ASK, type InboxItem, openAskOf } from "@repo/features/inbox-wire";
import type { LinkDestination } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  type ChatAsk,
  chatAskOf,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { type SetupAsked, setupItemAsked } from "@repo/features/setup-card-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { IRREVERSIBLE_WORDS } from "@repo/features/words";
import { isManager } from "@repo/features/workspace-managers-model";
import { ACT_KIND } from "@repo/host/acts";
import {
  ChannelMessage,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  FeedCard,
  MetaReason,
  MetaReasonWords,
  STATUS_TONE,
  TIME_LOOK,
  Time,
  useConfirmDialog,
} from "@repo/ui";
import { ACTOR_KIND } from "@repo/ui/actor-model";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { Equal } from "effect";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { type ActResult, askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import {
  DRAFT_PLACE,
  draftOfItem,
  holdsPicks,
  type KeptDraft,
  type ListedDraftPlace,
  useDraftWriter,
} from "../composer-drafts.js";
import { confirmFailure } from "../failure-report.js";
import { useMemberDirectory } from "../member-directory.js";
import { useSignedInAccountId } from "../settings/slack-config-token.js";
import { useMessageActions } from "../tasks/chat-message-actions.js";
import { EarlierFold } from "../tasks/earlier-fold.js";
import {
  ChatThreadMessage,
  FEED_WRITER,
  type FeedWriter,
  HeldItemMessage,
  usePersonParts,
} from "../tasks/feed-message.js";
import {
  AskControls,
  DraftQuestion,
  HeldControls,
  WaitingMarker,
} from "../tasks/inbox-ask-controls.js";
import { SendingReplyWords, useReader } from "../tasks/inbox-message.js";
import { InboxPictures } from "../tasks/inbox-pictures.js";
import { useManagerChatReads } from "../tasks/manager-chat-reads.js";
import { PlaceMark } from "../tasks/place-mark.js";
import { SetupAskCard } from "../tasks/setup-card.js";
import type { SkillSource } from "../tasks/skill-picker.js";
import type { InboxImageReads, TaskInboxControl } from "../tasks/use-task-inbox.js";
import { useListedAgent } from "../tasks/use-workspace-agents.js";
import { showToast } from "../toast.js";

const WORDS = {
  DRAFT: "Draft",
  DELETE: "Delete draft",
  SEND: "Send message",
  UNSENT: "The draft could not be sent. It is still here.",
  THREAD: "Thread",
  REPLY: "Reply",
  AGENT: "Agent",
  NO_WORDS: "Sent with no text",
} as const;

const DELETE_QUESTION: DialogQuestion = {
  title: "Delete draft?",
  body: `It will not be sent, and any files it carries go with it. ${IRREVERSIBLE_WORDS}`,
  verb: WORDS.DELETE,
  running: "Deleting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
};

type DraftSent = { readonly sent: true } | { readonly sent: false; readonly cause: unknown };

type SendAnswer =
  | ActResult<typeof ACT_KIND.AGENTS_INBOX_MESSAGE>
  | ActResult<typeof ACT_KIND.AGENTS_CHAT_SEND>
  | ActResult<typeof ACT_KIND.AGENTS_MESSAGE>;

function settled(answer: SendAnswer): DraftSent {
  return "failure" in answer ? { sent: false, cause: answer.failure } : { sent: true };
}

type DraftSendCommand =
  | {
      readonly kind: typeof ACT_KIND.AGENTS_INBOX_MESSAGE;
      readonly params: AgentInboxMessageParams;
    }
  | { readonly kind: typeof ACT_KIND.AGENTS_CHAT_SEND; readonly params: AgentChatSendParams }
  | { readonly kind: typeof ACT_KIND.AGENTS_MESSAGE; readonly params: AgentMessageParams };

function draftSendPlan(input: {
  readonly draft: KeptDraft<ListedDraftPlace>;
  readonly item: InboxItem | undefined;
  readonly agent: AgentSummary | undefined;
  readonly readerId: string | undefined;
  readonly clientKey: string;
}): DraftSendCommand | undefined {
  const { draft, item, agent, readerId, clientKey } = input;
  const { place } = draft;

  if (item !== undefined) {
    const kept = draftOfItem(draft, item);

    const inboxDraft: InboxDraft = {
      choices: kept.choices,
      values: kept.values,
      note: kept.text,
      attachments: inlineAttachmentsOf(kept.attachments),
      steps: kept.steps,
      press: kept.press,
    };

    const message = inboxThreadSend(
      inboxAskingThread(item),
      inboxDraft,
      readersItem(item, readerId),
    );

    if (message === undefined) return undefined;

    if (message.answers === undefined) {
      const chatRoot = managerAskMessage(item, agent?.kind);

      if (chatRoot !== undefined) {
        return {
          kind: ACT_KIND.AGENTS_CHAT_SEND,
          params: {
            agentId: place.agentId,
            text: message.text,
            clientKey,
            ...(message.attachments.length === 0
              ? undefined
              : { attachments: message.attachments }),
            threadRoot: chatRoot,
          },
        };
      }
    }

    return {
      kind: ACT_KIND.AGENTS_INBOX_MESSAGE,
      params: {
        itemId: item.id,
        text: message.text,
        clientKey,
        ...(message.attachments.length === 0 ? undefined : { attachments: message.attachments }),
        ...(message.answers === undefined ? undefined : { answers: message.answers }),
        ...(awaitsNod(inboxRowOf(item)) ? { revision: item.revision } : undefined),
      },
    };
  }

  if (place.kind === DRAFT_PLACE.INBOX) {
    if (holdsPicks(draft)) return undefined;
    const text = draft.text.trim();
    const attachments = inlineAttachmentsOf(draft.attachments);

    if (text === "" && attachments.length === 0) return undefined;

    return {
      kind: ACT_KIND.AGENTS_INBOX_MESSAGE,
      params: {
        itemId: place.itemId,
        text,
        clientKey,
        ...(attachments.length === 0 ? undefined : { attachments }),
        ...(draft.revision === undefined ? undefined : { revision: draft.revision }),
      },
    };
  }

  const threaded = place.thread !== undefined;

  if (!threaded && agent === undefined) return undefined;
  const text = draft.text.trim();
  const { attachments } = draft;

  if (text === "" && attachments.length === 0) return undefined;
  const toManager = threaded || (agent !== undefined && isManager(agent));

  if (toManager) {
    return {
      kind: ACT_KIND.AGENTS_CHAT_SEND,
      params: {
        agentId: place.agentId,
        text,
        clientKey,
        ...(attachments.length === 0 ? undefined : { attachments }),
        ...(place.thread === undefined ? undefined : { threadRoot: place.thread }),
      },
    };
  }

  return {
    kind: ACT_KIND.AGENTS_MESSAGE,
    params: {
      agentId: place.agentId,
      text,
      clientKey,
      ...(attachments.length === 0 ? undefined : { attachments }),
      ...(place.taskId === null ? undefined : { taskId: place.taskId }),
    },
  };
}

function useDraftSender(): (command: DraftSendCommand) => Promise<DraftSent> {
  const { mutateAsync: inboxMessage } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_MESSAGE));
  const { mutateAsync: chatSend } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SEND));
  const { mutateAsync: agentMessage } = useMutation(actMutation(ACT_KIND.AGENTS_MESSAGE));

  const ask = (command: DraftSendCommand): Promise<SendAnswer> => {
    switch (command.kind) {
      case ACT_KIND.AGENTS_INBOX_MESSAGE:
        return inboxMessage(command.params);
      case ACT_KIND.AGENTS_CHAT_SEND:
        return chatSend(command.params);
      case ACT_KIND.AGENTS_MESSAGE:
        return agentMessage(command.params);
    }
  };

  return async (command) => {
    try {
      return settled(await ask(command));
    } catch (cause) {
      return { sent: false, cause };
    }
  };
}

function useDraftSend(
  draft: KeptDraft<ListedDraftPlace>,
  item: InboxItem | undefined,
  onEdit: () => void,
): () => void {
  const writer = useDraftWriter();
  const sendDraft = useDraftSender();
  const agent = useListedAgent(draft.place.agentId);
  const { readerId } = useMemberDirectory();
  const accountId = useSignedInAccountId();
  const { place } = draft;

  return () => {
    const command = draftSendPlan({
      draft,
      item,
      agent,
      readerId: readerId ?? accountId,
      clientKey: crypto.randomUUID(),
    });

    if (command === undefined) {
      onEdit();

      return;
    }

    writer.drop((each) => Equal.equals(each, place));
    void sendDraft(command).then((sent) => {
      if (sent.sent) return;

      writer.update(place, () => draft);
      showToast({
        words: WORDS.UNSENT,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.DRAFT_SEND, cause: sent.cause },
        replayUnmasked: true,
      });
    });
  };
}

function useAgentPlace(agentId: string, title: string | null) {
  const agent = useListedAgent(agentId);
  const name = agent === undefined ? (title ?? WORDS.AGENT) : agentName(agent);

  return { agent, name };
}

function useMe() {
  const { readerId } = useMemberDirectory();
  const accountId = useSignedInAccountId();
  const userId = readerId ?? accountId;
  const me = useReader(userId);
  const name = me.kind === ACTOR_KIND.PERSON ? me.name : "";

  return usePersonParts(userId === undefined ? undefined : { userId, name }, undefined);
}

function PlaceGlyph({ agentId, name }: { agentId: string; name: string }): ReactNode {
  return <PlaceMark entity={{ kind: ENTITY_KIND.AGENT, agentId }} name={name} />;
}

const INBOX_IMAGES: InboxImageReads = {
  read: (itemId, attachmentId) =>
    askAct(ACT_KIND.AGENTS_INBOX_ATTACHMENT, { itemId, attachmentId }),
};

const NO_KEYWORDS: readonly string[] = [];

const NO_OP = (): void => undefined;

const LIVE_ASK = {
  SETUP: "setup",
  ASK: "ask",
} as const;

type DraftLiveAsk =
  | { readonly kind: typeof LIVE_ASK.SETUP; readonly item: InboxItem; readonly setup: SetupAsked }
  | { readonly kind: typeof LIVE_ASK.ASK; readonly chatAsk: ChatAsk };

function liveAskOf(
  item: InboxItem | undefined,
  readerId: string | undefined,
): DraftLiveAsk | undefined {
  if (item === undefined) return undefined;
  const chatAsk = chatAskOf(item, readerId);

  if (chatAsk === undefined) return undefined;

  if (chatAsk.ask.type === INBOX_ASK.SETUP) {
    const setup = setupItemAsked(item);

    return setup === undefined ? undefined : { kind: LIVE_ASK.SETUP, item, setup };
  }

  if (chatAsk.ask.type === INBOX_ASK.ANSWER && chatAsk.ask.fields === undefined) return undefined;

  return { kind: LIVE_ASK.ASK, chatAsk };
}

function useSetupInbox(readerId: string | undefined): Pick<TaskInboxControl, "onMessage"> {
  const { mutate } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_MESSAGE));

  return useMemo(
    () => ({
      onMessage: (item, draft, taken) => {
        const message = inboxThreadSend(
          inboxAskingThread(item),
          draft,
          readersItem(item, readerId),
        );

        if (message === undefined) return;
        mutate({
          itemId: item.id,
          text: message.text,
          clientKey: crypto.randomUUID(),
          ...(message.attachments.length === 0 ? undefined : { attachments: message.attachments }),
          ...(message.answers === undefined ? undefined : { answers: message.answers }),
          ...(awaitsNod(inboxRowOf(item)) ? { revision: item.revision } : undefined),
        });
        taken?.();
      },
    }),
    [mutate, readerId],
  );
}

function DraftLiveAskControls({
  live,
  draft,
  agent,
  skills,
  readerId,
}: {
  live: DraftLiveAsk;
  draft: KeptDraft<ListedDraftPlace>;
  agent: AgentSummary | undefined;
  skills: SkillSource | undefined;
  readerId: string | undefined;
}): ReactNode {
  const pane = useRef<HTMLDivElement>(null);
  const writer = useDraftWriter();
  const setupInbox = useSetupInbox(readerId);

  if (live.kind === LIVE_ASK.SETUP) {
    return (
      <SetupAskCard item={live.item} found={live.setup} inbox={setupInbox} readerId={readerId} />
    );
  }

  const { chatAsk } = live;

  if (chatAsk.kind === CHAT_ASK.OTHER) {
    return (
      <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
        <HeldControls ask={chatAsk.ask} title={chatAsk.item.title} draft={EMPTY_INBOX_DRAFT} />
        <WaitingMarker on={chatAsk.waitsOn} />
      </div>
    );
  }

  const kept = draftOfItem(draft, chatAsk.item);

  const onPicks = (next: InboxDraft) =>
    writer.update(draft.place, (was) => ({
      ...was,
      revision: chatAsk.item.revision,
      choices: next.choices,
      values: next.values,
      steps: next.steps,
      press: next.press,
    }));

  return (
    <div ref={pane} className="min-w-0">
      <DraftQuestion pane={pane}>
        <AskControls
          ask={chatAsk.ask}
          title={chatAsk.item.title}
          doors={{
            draft: inboxDraftOf(kept),
            disabled: false,
            text: {
              self: chatAsk.item.agentId,
              agent,
              skills,
              keywords: NO_KEYWORDS,
              onEnter: NO_OP,
            },
            onDraft: onPicks,
          }}
          numbered={false}
        />
      </DraftQuestion>
    </div>
  );
}

function ContextLine({
  agentId,
  message,
  writer,
  under = null,
}: {
  agentId: string;
  message: ManagerChatLiveMessage;
  writer: FeedWriter;
  under?: ReactNode;
}): React.JSX.Element {
  const actions = useMessageActions({ words: message.text });

  return (
    <ChatThreadMessage
      agentId={agentId}
      message={message}
      writer={writer}
      actions={{ ...actions, editor: undefined }}
      under={under}
    />
  );
}

function ThreadContext({
  agentId,
  root,
  item,
  askMessageId,
  liveAsk,
  fallback,
  onOpenManager,
}: {
  agentId: string;
  root: string;
  item: InboxItem | undefined;
  askMessageId: string | undefined;
  liveAsk: ReactNode;
  fallback: ReactNode;
  onOpenManager: () => void;
}): ReactNode {
  const { agent, name } = useAgentPlace(agentId, null);
  const { chat, threadPage } = useManagerChatReads(agentId, true, root);
  const [open, setOpen] = useState(false);
  const rootMessage = threadPage?.root ?? chat?.messages.find((message) => message.id === root);

  if (rootMessage === undefined) return fallback;

  const replies = (
    threadPage?.messages ??
    chat?.messages.filter((message) => message.threadRoot === root) ??
    []
  ).toSorted((one, other) => one.seq - other.seq);

  const latest = replies.at(-1);
  const hidden = Math.max(0, (rootMessage.thread?.count ?? replies.length) - 1);

  const writer = (message: ManagerChatLiveMessage): FeedWriter =>
    message.authorKind === MANAGER_CHAT_AUTHOR.PERSON
      ? {
          kind: FEED_WRITER.PERSON,
          who:
            message.authorUserId === null
              ? undefined
              : { userId: message.authorUserId, name: message.authorName },
        }
      : {
          kind: FEED_WRITER.AGENT,
          subject: undefined,
          name,
          face: agent?.face,
          models: undefined,
          onOpen: onOpenManager,
        };

  const line = (message: ManagerChatLiveMessage) => (
    <ContextLine
      key={message.id}
      agentId={agentId}
      message={message}
      writer={writer(message)}
      under={message.id === askMessageId ? liveAsk : null}
    />
  );

  const lines = (
    <>
      {line(rootMessage)}
      {open ? (
        replies.slice(0, -1).map(line)
      ) : (
        <EarlierFold count={hidden} onOpen={() => setOpen(true)} />
      )}
      {latest === undefined ? null : line(latest)}
    </>
  );

  return item === undefined ? (
    lines
  ) : (
    <InboxPictures itemId={item.id} control={INBOX_IMAGES}>
      {lines}
    </InboxPictures>
  );
}

function InboxAskContext({
  item,
  agent,
  name,
  liveAsk,
  onOpenAgent,
}: {
  item: InboxItem;
  agent: AgentSummary | undefined;
  name: string;
  liveAsk: ReactNode;
  onOpenAgent: () => void;
}): ReactNode {
  const askingThread = inboxAskingThread(item);
  const askingMessage = openAskOf(askingThread)?.message ?? askingThread.at(-1);

  if (askingMessage === undefined) {
    return liveAsk === null ? null : (
      <InboxPictures itemId={item.id} control={INBOX_IMAGES}>
        {liveAsk}
      </InboxPictures>
    );
  }

  return (
    <InboxPictures itemId={item.id} control={INBOX_IMAGES}>
      <HeldItemMessage
        item={item}
        message={askingMessage}
        marks={undefined}
        agent={{
          subject: undefined,
          name,
          face: agent?.face,
          models: undefined,
          onOpen: onOpenAgent,
        }}
        images={INBOX_IMAGES}
        under={liveAsk}
        onView={undefined}
      />
    </InboxPictures>
  );
}

function inboxDraftOf(draft: KeptDraft<ListedDraftPlace>): InboxDraft {
  return {
    choices: draft.choices,
    values: draft.values,
    note: draft.text,
    attachments: inlineAttachmentsOf(draft.attachments),
    steps: draft.steps,
    press: draft.press,
  };
}

function DraftPicks({
  draft,
  item,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  item: InboxItem | undefined;
}): ReactNode {
  const kept = item === undefined ? draft : draftOfItem(draft, item);

  if (!holdsPicks(kept)) return null;

  const lines = [
    ...kept.choices,
    ...kept.values
      .map(({ label, value }) => `${label}: ${String(value).trim()}`)
      .filter((line) => !line.endsWith(": ")),
    ...((kept.steps?.length ?? 0) > 0 ? [`${kept.steps?.length} checked`] : []),
    ...(kept.press !== undefined && kept.choices.length === 0 ? [kept.press] : []),
  ];

  if (lines.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-ui-6 text-caption">
      {lines.map((words) => (
        <MetaReasonWords key={words} reason={{ words, tone: STATUS_TONE.NEUTRAL }} />
      ))}
    </div>
  );
}

function DraftWords({ draft }: { draft: KeptDraft<ListedDraftPlace> }): ReactNode {
  return <SendingReplyWords text={draft.text} attachments={draft.attachments} uploading={false} />;
}

function DraftMessage({
  draft,
  item,
  hasLiveAsk,
  onEdit,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  item: InboxItem | undefined;
  hasLiveAsk: boolean;
  onEdit: () => void;
}): React.JSX.Element {
  const me = useMe();
  const writer = useDraftWriter();
  const send = useDraftSend(draft, item, onEdit);

  const deleting = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    neverBusyAct(() => writer.drop((each) => Equal.equals(each, draft.place))),
    confirmFailure(FAILURE_SURFACE.DRAFT_DELETE),
  );

  const actions = useMessageActions({
    words: draft.text,
    discard: {
      label: WORDS.DELETE,
      icon: <GLYPH.DELETE aria-hidden="true" />,
      danger: true,
      onSelect: deleting.ask,
    },
    onEdit,
    send: {
      label: WORDS.SEND,
      icon: <GLYPH.DRAFTS_AND_SENT aria-hidden="true" />,
      onSelect: send,
    },
  });

  return (
    <>
      <ChannelMessage
        avatar={me.avatar}
        name={me.name}
        at={<MetaReason reason={{ words: WORDS.DRAFT, tone: STATUS_TONE.ATTENTION }} />}
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
      >
        {hasLiveAsk ? null : <DraftPicks draft={draft} item={item} />}
        <DraftWords draft={draft} />
      </ChannelMessage>
      {actions.menu}
      <ConfirmDialog open confirm={deleting} question={DELETE_QUESTION} />
    </>
  );
}

export function DraftCard({
  draft,
  item,
  skills,
  onEdit,
  onOpenAgent,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  item?: InboxItem | undefined;
  skills?: SkillSource | undefined;
  onEdit: () => void;
  onOpenAgent: () => void;
}): React.JSX.Element {
  const { place } = draft;
  const { agent, name } = useAgentPlace(place.agentId, null);
  const { readerId } = useMemberDirectory();
  const accountId = useSignedInAccountId();
  const viewerId = readerId ?? accountId;
  const reply = place.kind === DRAFT_PLACE.INBOX;
  const chatRoot = item === undefined ? undefined : managerAskMessage(item, agent?.kind);
  const thread = place.kind === DRAFT_PLACE.AGENT ? place.thread : chatRoot;
  const live = liveAskOf(item, viewerId);

  const liveAsk =
    live === undefined ? null : (
      <DraftLiveAskControls
        live={live}
        draft={draft}
        agent={agent}
        skills={skills}
        readerId={viewerId}
      />
    );

  const itemContext =
    item === undefined ? null : (
      <InboxAskContext
        item={item}
        agent={agent}
        name={name}
        liveAsk={liveAsk}
        onOpenAgent={onOpenAgent}
      />
    );

  const title = reply
    ? (item?.title ?? WORDS.REPLY)
    : thread === undefined
      ? undefined
      : (item?.title ?? WORDS.THREAD);

  return (
    <FeedCard
      place={name}
      title={title}
      glyph={<PlaceGlyph agentId={place.agentId} name={name} />}
      onOpenPlace={onOpenAgent}
      onPress={onEdit}
    >
      {thread === undefined ? (
        itemContext
      ) : (
        <ThreadContext
          agentId={place.agentId}
          root={thread}
          item={item}
          askMessageId={chatRoot}
          liveAsk={liveAsk}
          fallback={itemContext}
          onOpenManager={onOpenAgent}
        />
      )}
      <DraftMessage draft={draft} item={item} hasLiveAsk={live !== undefined} onEdit={onEdit} />
    </FeedCard>
  );
}

export function SentCard({
  sent,
  link,
  onOpen,
  onOpenAgent,
}: {
  sent: SentRow;
  link: LinkDestination;
  onOpen: () => void;
  onOpenAgent: () => void;
}): React.JSX.Element {
  const { name } = useAgentPlace(sent.agentId, sent.agentTitle);
  const me = useMe();
  const reply = sent.place === SENT_PLACE.ITEM;
  const threaded = reply || sent.threadRoot !== null;
  const titled = reply ? (sent.itemTitle ?? WORDS.REPLY) : undefined;

  const actions = useMessageActions({
    words: sent.text,
    onThread: threaded ? onOpen : undefined,
    link,
  });

  return (
    <FeedCard
      place={name}
      title={titled ?? (threaded ? WORDS.THREAD : undefined)}
      glyph={<PlaceGlyph agentId={sent.agentId} name={name} />}
      onOpenPlace={onOpenAgent}
      onPress={onOpen}
    >
      <ChannelMessage
        avatar={me.avatar}
        name={me.name}
        at={<Time at={sent.sentAt} look={TIME_LOOK.DAY} />}
        sentAt={sent.sentAt}
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
      >
        {sent.text === "" ? (
          <MetaReason reason={{ words: WORDS.NO_WORDS, tone: STATUS_TONE.NEUTRAL }} />
        ) : (
          <SendingReplyWords text={sent.text} attachments={[]} uploading={false} />
        )}
      </ChannelMessage>
      {actions.menu}
    </FeedCard>
  );
}
