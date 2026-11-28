/**
 * manager-chat-ask.tsx -- a Manager's ask on the chat message it stands on: answered in the message's thread's box while it waits on the reader, held still under the message while it waits on someone else, and as the answer left it once answered.
 *
 * A Manager's chat message whose id is the key of one of that Manager's own
 * Inbox items (`@repo/features/manager-chat-ask`) carries the item's ask.
 * The Manager's page reads its items as its Inbox tab does
 * (`use-task-inbox.ts`) and hands them down by the message they stand on
 * (`ManagerAsksProvider`), so the chat and its threads read the same items
 * the Inbox does, and an answer moves them all together.
 *
 * The message may be a thread's root or a reply in it. In its thread, an
 * open ask waiting on the reader stands in the thread's box exactly as an Inbox thread's box holds it: the Inbox's own
 * box (`inbox-answer-box.tsx`) with the ask's controls over its field, which
 * then asks to "Add a note", and Send answering through the Inbox's answer
 * act with the note beside it (`TaskInboxControl.onMessage`). Once answered,
 * the thread's box is the chat's again, and the answer stands on the
 * message as the Inbox's answered card. An ask waiting on another member
 * stands under the message with nothing to press, saying whom it waits on.
 */

import type { AgentSummary } from "@repo/features/agent-wire";
import { EMPTY_INBOX_DRAFT, type InboxDraft } from "@repo/features/inbox-draft";
import { INBOX_ASK, type InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  CHAT_ASK,
  type ChatAsk,
  chatAskOf,
  managerAskMessage,
} from "@repo/features/manager-chat-ask";
import { QuietWords } from "@repo/ui";
import { createContext, type ReactNode, type RefObject, useContext, useRef } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import {
  AnsweredCard,
  AskControls,
  DraftQuestion,
  HeldControls,
  sendFromPane,
} from "./inbox-ask-controls.js";
import { InboxPictures } from "./inbox-pictures.js";
import type { AgentsControl } from "./use-agents.js";
import type { TaskInboxControl } from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";

/** What a Manager's page hands its chat of its asks: its items by the message each stands on, and the Inbox's doors that answer them. */
export interface ManagerAsks {
  /** The Manager's own items that stand on a chat message, root or reply, by the message's id (`chatAsksByMessage`). */
  readonly byMessage: ReadonlyMap<string, InboxItem>;
  /** The Manager's items as its Inbox tab reads and answers them. */
  readonly inbox: TaskInboxControl;
  /** The agents' doors the box's model chip and servers change the Manager through. */
  readonly agents: AgentsControl;
  /** The account reading the chat; none before it is known. */
  readonly readerId: string | undefined;
}

const ManagerAsksContext = createContext<ManagerAsks | undefined>(undefined);

/** Hands a Manager's chat its asks. */
export const ManagerAsksProvider = ManagerAsksContext.Provider;

/** Words for whom a held ask waits on. */
function waitingOnWords(name: string): string {
  return `Waiting on ${name}`;
}

/** The ask waiting on the reader that the latest of `messages` carrying one carries; none where none waits on them. */
function readerAskOf(
  asks: ManagerAsks,
  messages: readonly string[],
): Extract<ChatAsk, { kind: typeof CHAT_ASK.READER }> | undefined {
  for (const id of messages.toReversed()) {
    const item = asks.byMessage.get(id);
    const ask = item === undefined ? undefined : chatAskOf(item, asks.readerId);

    if (ask?.kind === CHAT_ASK.READER) return ask;
  }

  return undefined;
}

/** The ask the chat message `messageId` carries, where it stands for the reader; none for a message that asks nothing. */
function useChatAsk(messageId: string): { asks: ManagerAsks; ask: ChatAsk } | undefined {
  const asks = useContext(ManagerAsksContext);
  const item = asks?.byMessage.get(messageId);
  const ask = item === undefined ? undefined : chatAskOf(item, asks?.readerId);

  return asks === undefined || ask === undefined ? undefined : { asks, ask };
}

/**
 * The ask a Manager's message carries, under its words: the answer it was
 * given, or, while it waits on another member, its controls held still and
 * whom it waits on; nothing while it waits on the reader, whose thread's
 * box holds it, nor for a message that asks nothing.
 */
export function ChatMessageAsk({ messageId }: { messageId: string }): React.JSX.Element | null {
  const found = useChatAsk(messageId);

  if (found === undefined) return null;
  const { ask } = found;

  switch (ask.kind) {
    case CHAT_ASK.READER:
      return null;
    case CHAT_ASK.ANSWERED:
      return <AnsweredCard ask={ask.ask} title={ask.item.title} answers={ask.answers} />;
    case CHAT_ASK.OTHER:
      return (
        <div className="flex min-w-0 flex-col gap-block-gap pt-tight-gap" data-chat-ask="">
          <HeldControls ask={ask.ask} title={ask.item.title} draft={EMPTY_INBOX_DRAFT} />
          <QuietWords>{waitingOnWords(ask.waitsOn.name)}</QuietWords>
        </div>
      );
  }
}

/**
 * Opens a Manager's ask where it is answered: the Manager's page, on
 * Messages, with the thread of the message it stands on open beside the
 * chat, the message brought into view; answers whether `item` was one, so
 * any other item opens as its row opens it.
 */
export function useOpenManagerAsk(
  tasks: Pick<TasksControl, "agentView" | "onRevealMessage">,
): (item: Pick<InboxItem, "agentId" | "key">) => boolean {
  const { agents } = useTaskListCollections();

  return (item) => {
    const message = managerAskMessage(item, agents.get(item.agentId)?.kind);

    if (message === undefined) return false;
    tasks.agentView.onOpen(item.agentId);
    tasks.onRevealMessage(
      { kind: LINK_DESTINATION.MESSAGE, agentId: item.agentId, messageId: message },
      true,
    );

    return true;
  };
}

/** The thread's box while one of its messages' asks waits on the reader: the Inbox's own box, its controls over the field. */
function AskBox({
  asks,
  item,
  ask,
  agent,
  replyScope,
}: {
  asks: ManagerAsks;
  item: InboxItem;
  ask: Extract<ChatAsk, { kind: typeof CHAT_ASK.READER }>["ask"];
  agent: AgentSummary;
  replyScope: RefObject<HTMLElement | null>;
}): React.JSX.Element {
  const { inbox, agents, readerId } = asks;
  const pane = useRef<HTMLDivElement>(null);
  const draft = inbox.draftOf(item);
  // Note that an ask of words alone has no controls, so the box stands plain and its words answer it.
  const wordsAlone = ask.type === INBOX_ASK.ANSWER && ask.fields === undefined;
  // Note that the controls write the picks alone, never the words, which the box reads and writes where it stands.
  const onDraft = (next: InboxDraft) => inbox.onPicks(item, next);

  const question = wordsAlone ? undefined : (
    <DraftQuestion pane={pane}>
      <AskControls
        ask={ask}
        title={item.title}
        doors={{
          draft,
          disabled: false,
          text: {
            self: item.agentId,
            agent,
            skills: agents.readSkills,
            keywords: agents.keywords,
            onEnter: () => sendFromPane(pane.current),
          },
          onDraft,
        }}
      />
    </DraftQuestion>
  );

  return (
    <div ref={pane} className="min-w-0">
      <InboxPictures itemId={item.id} control={inbox.images}>
        <InboxAnswerBox
          item={item}
          readerId={readerId}
          control={inbox}
          agent={agent}
          agents={agents}
          thread={item.thread ?? []}
          controls={question}
          skills={agents.readSkills}
          keywords={agents.keywords}
          replyScope={replyScope}
          onUnarchiveAgent={() => agents.onArchive(item.agentId, false)}
        />
      </InboxPictures>
    </div>
  );
}

/**
 * The box at the foot of a Manager's thread: the Inbox's box holding the
 * ask the latest of the thread's `messages` carries while it waits on the
 * reader, root or reply alike, else `chatBox`, the chat's own box replying
 * in the thread.
 */
export function ChatThreadBox({
  messages,
  agent,
  replyScope,
  chatBox,
}: {
  /** The thread's messages by id, its root first. */
  messages: readonly string[];
  agent: AgentSummary;
  /** The thread whose words the box stands Reply over, quoting them in. */
  replyScope: RefObject<HTMLElement | null>;
  chatBox: ReactNode;
}): ReactNode {
  const asks = useContext(ManagerAsksContext);
  const asking = asks === undefined ? undefined : readerAskOf(asks, messages);

  if (asks === undefined || asking === undefined) return chatBox;

  return (
    <AskBox
      key={asking.item.id}
      asks={asks}
      item={asking.item}
      ask={asking.ask}
      agent={agent}
      replyScope={replyScope}
    />
  );
}
