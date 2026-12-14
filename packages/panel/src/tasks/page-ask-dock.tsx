import { ENTITY_KIND } from "@repo/features/entity-kind";
import { inboxAskingThread } from "@repo/features/inbox-digest";
import { FEED_NEED, FEED_NEED_WORDS } from "@repo/features/inbox-feed-model";
import { INBOX_ASK, type InboxMessage, openAskOf } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskOf, managerAskMessage } from "@repo/features/manager-chat-ask";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { heldValue } from "@repo/host/held-read";
import { DockedTray } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext, useMemo, useRef, useState } from "react";
import { usePageAskHeight } from "../desktop/folded-groups.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { HeldReplies } from "./held-reply.js";
import { MessageWords } from "./inbox-message.js";
import { InboxPictures } from "./inbox-pictures.js";
import { ItemReplyBox } from "./manager-chat-ask.js";
import {
  chatMessageIn,
  heldItems,
  messageNamesPage,
  type PlacedPageAsk,
  placedPageAskOf,
  threadAskOf,
} from "./page-ask.js";
import { PlaceMark } from "./place-mark.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";
import { useKnownNames } from "./use-known-names.js";
import { type InboxImageReads, useTaskInbox } from "./use-task-inbox.js";

const PAGE_ASK_WORDS = {
  LABEL: "Ask on this page",
  OPEN: "Decide",
  CLOSE: "Hide",
  RESIZE: "Resize ask",
} as const;

const TRAY_WORDS = {
  reason: FEED_NEED_WORDS[FEED_NEED.ASK],
  open: PAGE_ASK_WORDS.OPEN,
  close: PAGE_ASK_WORDS.CLOSE,
  resize: PAGE_ASK_WORDS.RESIZE,
} as const;

const ChosenPageAskContext = createContext<string | undefined>(undefined);

export interface ChosenThread {
  readonly managerId: string;
  readonly root: string;
}

export function ChosenPageAsk({
  item,
  thread,
  readerId,
  children,
}: {
  item?: string | undefined;
  thread?: ChosenThread | undefined;
  readerId: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const held = heldValue(useInboxItems(INBOX_ITEMS_REACH.ATTENTION));

  const threads = heldValue(
    useHeld(managerThreadsQuery(thread === undefined ? undefined : readerId)),
  );

  const summary = threads?.threads.find(
    (each) => each.agentId === thread?.managerId && each.rootId === thread?.root,
  );

  const chosen = useMemo(() => {
    if (item !== undefined || thread === undefined || held === undefined) return item;

    const messageIds = [
      thread.root,
      ...(summary?.askedEarlier ?? []).map((each) => each.id),
      ...(summary?.replies ?? []).map((each) => each.id),
    ];

    return threadAskOf({ items: heldItems(held), managerId: thread.managerId, messageIds });
  }, [item, thread, held, summary]);

  return <ChosenPageAskContext value={chosen}>{children}</ChosenPageAskContext>;
}

export function PageAskContext({
  agentId,
  itemId,
  message,
  said,
  images,
}: {
  agentId: string;
  itemId: string;
  message: InboxMessage;
  said: ManagerChatLiveMessage | undefined;
  images: InboxImageReads;
}): React.JSX.Element {
  const pictures = useAgentPictureDoor(agentId);

  if (said === undefined) {
    return <MessageWords agentId={agentId} itemId={itemId} message={message} images={images} />;
  }

  return (
    <AgentPicturesProvider value={pictures}>
      <ChatMessageBody agentId={agentId} message={said}>
        {(body) => (
          <>
            {body.files}
            {body.words}
          </>
        )}
      </ChatMessageBody>
    </AgentPicturesProvider>
  );
}

export function PageAskDock({
  pageId,
  agents,
}: {
  pageId: string;
  agents: AgentsControl;
}): React.JSX.Element | null {
  const read = useInboxItems(INBOX_ITEMS_REACH.ATTENTION);
  const chosen = useContext(ChosenPageAskContext);
  const held = heldValue(read);
  const readerId = agents.me;

  const found = useMemo(
    () => (held === undefined ? undefined : placedPageAskOf({ held, pageId, readerId, chosen })),
    [held, pageId, readerId, chosen],
  );

  if (found === undefined) return null;

  return <PageAskTray key={found.item.id} found={found} pageId={pageId} agents={agents} />;
}

function PageAskTray({
  found,
  pageId,
  agents,
}: {
  found: PlacedPageAsk;
  pageId: string;
  agents: AgentsControl;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const tray = usePageAskHeight();
  const readerId = agents.me;
  const scope = useRef<HTMLDivElement>(null);

  const inbox = useTaskInbox({
    taskId: found.taskId,
    agentId: found.taskId === undefined ? found.item.agentId : undefined,
    shown: true,
    waiting: true,
    readerId,
    agents,
  });

  const known = useKnownNames();
  const agent = agents.agents?.find((each) => each.id === found.item.agentId);
  const chatId = managerAskMessage(found.item, agent?.kind);
  const { threads } = useFeedThreads(chatId === undefined ? undefined : readerId, undefined);

  const held = [...inbox.board.open, ...inbox.board.settled].find(
    (each) => each.id === found.item.id,
  );

  const item = held ?? found.item;
  const asker = known.agents.get(item.agentId) ?? agent?.title ?? "";
  const asked = chatAskOf(item, readerId);
  const message = openAskOf(inboxAskingThread(item))?.message;
  const said = chatId === undefined ? undefined : chatMessageIn(threads, item.agentId, chatId);

  if (
    asked?.kind !== CHAT_ASK.READER ||
    asked.ask.type === INBOX_ASK.SETUP ||
    message === undefined ||
    !messageNamesPage(message, pageId)
  ) {
    return null;
  }

  return (
    <DockedTray
      label={PAGE_ASK_WORDS.LABEL}
      words={TRAY_WORDS}
      place={{
        label: asker,
        glyph: (
          <PlaceMark entity={{ kind: ENTITY_KIND.AGENT, agentId: item.agentId }} name={asker} />
        ),
      }}
      summary={<ReplayPrivate>{item.title}</ReplayPrivate>}
      summaryWords={item.title}
      open={open}
      onOpenChange={setOpen}
      height={tray.height}
      onResize={tray.onResize}
      context={
        <ReplayPrivate>
          <InboxPictures itemId={item.id} control={inbox.images}>
            <PageAskContext
              agentId={item.agentId}
              itemId={item.id}
              message={message}
              said={said}
              images={inbox.images}
            />
          </InboxPictures>
        </ReplayPrivate>
      }
    >
      <ReplayPrivate>
        <InboxPictures itemId={item.id} control={inbox.images}>
          <div ref={scope} className="page-ask-tray flex min-w-0 flex-col gap-block-gap">
            <HeldReplies inbox={inbox} item={item} readerId={readerId} />
            <ItemReplyBox
              inbox={inbox}
              agents={agents}
              readerId={readerId}
              item={item}
              ask={asked.ask}
              agent={agent}
              skills={agents.readSkills}
              keywords={agents.keywords}
              replyScope={scope}
            />
          </div>
        </InboxPictures>
      </ReplayPrivate>
    </DockedTray>
  );
}
