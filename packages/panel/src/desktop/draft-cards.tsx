import type {
  AgentChatSendParams,
  AgentInboxMessageParams,
  AgentMessageParams,
} from "@repo/features/agent-view";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { LinkDestination } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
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
  STATUS_TONE,
  TIME_LOOK,
  Time,
  useConfirmDialog,
} from "@repo/ui";
import { ACTOR_KIND } from "@repo/ui/actor-model";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { ActResult } from "../act.js";
import { actMutation } from "../act-mutations.js";
import {
  DRAFT_PLACE,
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
  usePersonParts,
} from "../tasks/feed-message.js";
import { useReader } from "../tasks/inbox-message.js";
import { useManagerChatReads } from "../tasks/manager-chat-reads.js";
import { PlaceMark } from "../tasks/place-mark.js";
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

function sentDirectly(draft: KeptDraft<ListedDraftPlace>): boolean {
  return draft.text.trim() !== "" && draft.attachments.length === 0 && !holdsPicks(draft);
}

function useDraftSender(): (
  draft: KeptDraft<ListedDraftPlace>,
  toManager: boolean,
) => Promise<DraftSent> {
  const { mutateAsync: inboxMessage } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_MESSAGE));
  const { mutateAsync: chatSend } = useMutation(actMutation(ACT_KIND.AGENTS_CHAT_SEND));
  const { mutateAsync: agentMessage } = useMutation(actMutation(ACT_KIND.AGENTS_MESSAGE));

  const ask = (draft: KeptDraft<ListedDraftPlace>, toManager: boolean): Promise<SendAnswer> => {
    const { place } = draft;
    const clientKey = crypto.randomUUID();
    const text = draft.text.trim();

    if (place.kind === DRAFT_PLACE.INBOX) {
      const asked: AgentInboxMessageParams = { itemId: place.itemId, text, clientKey };

      return inboxMessage(
        draft.revision === undefined ? asked : { ...asked, revision: draft.revision },
      );
    }

    if (toManager) {
      const asked: AgentChatSendParams = { agentId: place.agentId, text, clientKey };

      return chatSend(place.thread === undefined ? asked : { ...asked, threadRoot: place.thread });
    }

    const asked: AgentMessageParams = { agentId: place.agentId, text, clientKey };

    return agentMessage(place.taskId === null ? asked : { ...asked, taskId: place.taskId });
  };

  return async (draft, toManager) => {
    try {
      return settled(await ask(draft, toManager));
    } catch (cause) {
      return { sent: false, cause };
    }
  };
}

function useDraftSend(draft: KeptDraft<ListedDraftPlace>, onEdit: () => void): () => void {
  const writer = useDraftWriter();
  const sendDraft = useDraftSender();
  const agent = useListedAgent(draft.place.agentId);
  const { place } = draft;
  const threaded = place.kind === DRAFT_PLACE.AGENT && place.thread !== undefined;
  const toManager = threaded || (agent !== undefined && isManager(agent));
  const known = place.kind === DRAFT_PLACE.INBOX || threaded || agent !== undefined;

  return () => {
    if (!known || !sentDirectly(draft)) {
      onEdit();

      return;
    }

    writer.drop((each) => each === place);
    void sendDraft(draft, toManager).then((sent) => {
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

function ContextLine({
  agentId,
  message,
  writer,
}: {
  agentId: string;
  message: ManagerChatLiveMessage;
  writer: FeedWriter;
}): React.JSX.Element {
  const actions = useMessageActions({ words: message.text });

  return (
    <ChatThreadMessage
      agentId={agentId}
      message={message}
      writer={writer}
      actions={{ ...actions, editor: undefined }}
      under={null}
    />
  );
}

function ThreadContext({
  agentId,
  root,
  onOpenManager,
}: {
  agentId: string;
  root: string;
  onOpenManager: () => void;
}): ReactNode {
  const { agent, name } = useAgentPlace(agentId, null);
  const { chat, threadPage } = useManagerChatReads(agentId, true, root);
  const [open, setOpen] = useState(false);
  const rootMessage = threadPage?.root ?? chat?.messages.find((message) => message.id === root);

  if (rootMessage === undefined) return null;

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
    <ContextLine key={message.id} agentId={agentId} message={message} writer={writer(message)} />
  );

  return (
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
}

function DraftMessage({
  draft,
  onEdit,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  onEdit: () => void;
}): React.JSX.Element {
  const me = useMe();
  const writer = useDraftWriter();
  const send = useDraftSend(draft, onEdit);

  const deleting = useConfirmDialog(
    { subject: true, surfaceOpen: true },
    neverBusyAct(() => writer.drop((each) => each === draft.place)),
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
        <span className="whitespace-pre-wrap wrap-anywhere">{draft.text}</span>
      </ChannelMessage>
      {actions.menu}
      <ConfirmDialog open confirm={deleting} question={DELETE_QUESTION} />
    </>
  );
}

export function DraftCard({
  draft,
  onEdit,
  onOpenAgent,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  onEdit: () => void;
  onOpenAgent: () => void;
}): React.JSX.Element {
  const { place } = draft;
  const { name } = useAgentPlace(place.agentId, null);
  const thread = place.kind === DRAFT_PLACE.AGENT ? place.thread : undefined;
  const reply = place.kind === DRAFT_PLACE.INBOX;

  return (
    <FeedCard
      place={name}
      title={reply ? WORDS.REPLY : thread === undefined ? undefined : WORDS.THREAD}
      glyph={<PlaceGlyph agentId={place.agentId} name={name} />}
      onOpenPlace={onOpenAgent}
    >
      {thread === undefined ? null : (
        <ThreadContext agentId={place.agentId} root={thread} onOpenManager={onOpenAgent} />
      )}
      <DraftMessage draft={draft} onEdit={onEdit} />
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
          <span className="whitespace-pre-wrap wrap-anywhere">{sent.text}</span>
        )}
      </ChannelMessage>
      {actions.menu}
    </FeedCard>
  );
}
