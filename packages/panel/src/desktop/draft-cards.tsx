import type {
  AgentChatSendParams,
  AgentInboxMessageParams,
  AgentMessageParams,
} from "@repo/features/agent-view";
import { type AgentSummary, inlineAttachmentsOf } from "@repo/features/agent-wire";
import type { ComposerDraftClear } from "@repo/features/composer-draft-clear";
import {
  DRAFTS_SENT_WORDS,
  draftPickSummary,
  sentPlaceTitle,
} from "@repo/features/drafts-sent-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { inboxAskingThread, inboxRowOf } from "@repo/features/inbox-digest";
import { type InboxDraft, inboxThreadSend } from "@repo/features/inbox-draft";
import { awaitsNod, knownAsk, readersItem } from "@repo/features/inbox-list-model";
import { INBOX_ASK, type InboxItem, openAskOf } from "@repo/features/inbox-wire";
import type { LinkDestination } from "@repo/features/link-grammar";
import { managerAskMessage } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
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
  useConfirmDialog,
} from "@repo/ui";
import { ACTOR_KIND } from "@repo/ui/actor-model";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { Equal } from "effect";
import { type ReactNode, useState } from "react";
import type { ActResult } from "../act.js";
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
  SentFeedMessage,
  sentCopiedWords,
  usePersonParts,
} from "../tasks/feed-message.js";
import { HeldControls } from "../tasks/inbox-ask-controls.js";
import { SendingReplyWords, useReader } from "../tasks/inbox-message.js";
import { useManagerChatReads } from "../tasks/manager-chat-reads.js";
import { PlaceMark } from "../tasks/place-mark.js";
import { useListedAgent } from "../tasks/use-workspace-agents.js";
import { showToast } from "../toast.js";
import { standingPicks } from "./workspace-drafts.js";

const WORDS = DRAFTS_SENT_WORDS;

const DELETE_QUESTION: DialogQuestion = {
  title: WORDS.DELETE_TITLE,
  body: WORDS.DELETE_BODY,
  verb: WORDS.DELETE,
  running: WORDS.DELETING,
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

  const answering =
    item !== undefined &&
    (place.kind === DRAFT_PLACE.INBOX || holdsPicks(draftOfItem(draft, item)));

  if (answering) {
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
      true,
    );

    if (message === undefined) return undefined;

    if (message.answers === undefined) {
      const chatRoot = item.chatThread ?? managerAskMessage(item, agent?.kind);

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

function clearing(
  command: DraftSendCommand,
  clearsDraft: ComposerDraftClear | undefined,
): DraftSendCommand {
  if (clearsDraft === undefined) return command;

  switch (command.kind) {
    case ACT_KIND.AGENTS_INBOX_MESSAGE:
      return { kind: command.kind, params: { ...command.params, clearsDraft } };
    case ACT_KIND.AGENTS_CHAT_SEND:
      return { kind: command.kind, params: { ...command.params, clearsDraft } };
    case ACT_KIND.AGENTS_MESSAGE:
      return { kind: command.kind, params: { ...command.params, clearsDraft } };
  }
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

    void sendDraft(clearing(command, writer.sent(place))).then((sent) => {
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

function useMeWho() {
  const { readerId } = useMemberDirectory();
  const accountId = useSignedInAccountId();
  const userId = readerId ?? accountId;
  const me = useReader(userId);

  return userId === undefined
    ? undefined
    : { userId, name: me.kind === ACTOR_KIND.PERSON ? me.name : "" };
}

function useMe() {
  return usePersonParts(useMeWho(), undefined);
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
  const actions = useMessageActions({
    words: message.text,
    raw: {
      text: message.text,
      pictures: message.attachments,
      versions: message.editedAt === null ? undefined : { agentId, message },
      sent:
        message.authorKind === MANAGER_CHAT_AUTHOR.PERSON
          ? { agentId, messageId: message.id }
          : undefined,
    },
  });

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
  const kept = standingPicks(draft, item);

  if (!holdsPicks(kept)) return null;
  const asking = item === undefined ? undefined : openAskOf(inboxAskingThread(item));

  if (asking !== undefined && knownAsk(asking.ask) && asking.ask.type !== INBOX_ASK.SETUP) {
    return (
      <div className="flex min-w-0 flex-col gap-ui-4">
        <HeldControls ask={asking.ask} title={item?.title} draft={inboxDraftOf(kept)} />
      </div>
    );
  }

  const lines = draftPickSummary(kept);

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
  onEdit,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  item: InboxItem | undefined;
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
        <DraftPicks draft={draft} item={item} />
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
  onEdit,
  onOpenAgent,
}: {
  draft: KeptDraft<ListedDraftPlace>;
  item?: InboxItem | undefined;
  onEdit: () => void;
  onOpenAgent: () => void;
}): React.JSX.Element {
  const { place } = draft;
  const { agent, name } = useAgentPlace(place.agentId, null);
  const reply = place.kind === DRAFT_PLACE.INBOX;

  const chatRoot =
    reply && item !== undefined
      ? (item.chatThread ?? managerAskMessage(item, agent?.kind))
      : undefined;

  const thread = place.kind === DRAFT_PLACE.AGENT ? place.thread : chatRoot;

  const title = reply
    ? (item?.title ?? WORDS.REPLY)
    : thread === undefined
      ? undefined
      : WORDS.THREAD;

  return (
    <FeedCard
      place={name}
      title={title}
      glyph={<PlaceGlyph agentId={place.agentId} name={name} />}
      onOpenPlace={onOpenAgent}
      onPress={onEdit}
    >
      {thread === undefined ? null : (
        <ThreadContext agentId={place.agentId} root={thread} onOpenManager={onOpenAgent} />
      )}
      <DraftMessage draft={draft} item={item} onEdit={onEdit} />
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
  const who = useMeWho();
  const reply = sent.place === SENT_PLACE.ITEM;
  const threaded = reply || sent.threadRoot !== null;
  const title = sentPlaceTitle(sent);

  const actions = useMessageActions({
    words: sentCopiedWords(sent),
    raw: { text: sent.text },
    onThread: threaded ? onOpen : undefined,
    link,
  });

  return (
    <FeedCard
      place={name}
      title={title}
      glyph={<PlaceGlyph agentId={sent.agentId} name={name} />}
      onOpenPlace={onOpenAgent}
      onPress={onOpen}
    >
      <SentFeedMessage sent={sent} writer={{ kind: FEED_WRITER.PERSON, who }} actions={actions} />
    </FeedCard>
  );
}
