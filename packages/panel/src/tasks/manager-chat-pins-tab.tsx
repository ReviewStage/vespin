import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { CHAT_PIN_WORDS, CHAT_PINS_TAB_WORDS } from "@repo/features/manager-chat-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { BUTTON_SIZE, EmptyState, FeedCard, IconButton, Tooltip } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { managerChatPinsQuery, managerChatPinsRetryMutation, useHeld } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { useChatMessageActions } from "./chat-message-actions.js";
import { ChatThreadMessage, FEED_WRITER, type FeedWriter } from "./feed-message.js";
import { listedSubject } from "./inbox-feed.js";
import { type ChatPin, useChatPin } from "./manager-chat-pins.js";
import { type ChatReact, ChatReactions, useChatReact } from "./manager-chat-reactions.js";
import { TranscriptReadFailed } from "./transcript-read-failed.js";
import type { AgentsControl } from "./use-agents.js";
import type { TasksControl } from "./use-tasks-tab.js";

interface PinDoors {
  readonly managerId: string;
  readonly writerOf: (message: ManagerChatLiveMessage) => FeedWriter;
  readonly react: ChatReact;
  readonly pin: ChatPin;
  readonly onOpen: (message: ManagerChatLiveMessage) => void;
  readonly onOpenManager: () => void;
}

function PinnedCard({
  message,
  doors,
}: {
  message: ManagerChatLiveMessage;
  doors: PinDoors;
}): React.JSX.Element {
  const open = () => doors.onOpen(message);

  const actions = useChatMessageActions({
    message,
    react: doors.react,
    pin: doors.pin,
    onThread: open,
    link: { kind: LINK_DESTINATION.MESSAGE, agentId: doors.managerId, messageId: message.id },
  });

  return (
    <FeedCard
      place={message.threadRoot === null ? CHAT_PINS_TAB_WORDS.THREAD : CHAT_PINS_TAB_WORDS.REPLY}
      glyph={<GLYPH.COMMENT aria-hidden="true" />}
      onOpenPlace={open}
      actions={
        <Tooltip label={CHAT_PIN_WORDS.UNPIN}>
          <IconButton
            icon={<GLYPH.UNPIN />}
            label={CHAT_PIN_WORDS.UNPIN}
            size={BUTTON_SIZE.COMPACT}
            onClick={() => doors.pin(message.id, false)}
          />
        </Tooltip>
      }
    >
      <ChatThreadMessage
        message={message}
        writer={doors.writerOf(message)}
        actions={actions}
        under={
          <ChatReactions
            message={message}
            react={doors.react}
            agent={{ agentId: doors.managerId, face: undefined, onOpen: doors.onOpenManager }}
          />
        }
      />
    </FeedCard>
  );
}

export function ManagerChatPinsTab({
  tasks,
  agents,
  managerId,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  managerId: string;
}): React.JSX.Element | null {
  const read = useHeld(managerChatPinsQuery(managerId));
  const { mutate: retry } = useMutation(managerChatPinsRetryMutation());
  const { agents: listed } = useTaskListCollections();
  const manager = useTaskListRow(listed, managerId);
  const pictures = useAgentPictureDoor(managerId);
  const react = useChatReact(managerId);
  const pin = useChatPin(managerId);
  const pins = heldValue(read)?.messages;

  const doors: PinDoors = {
    managerId,
    react,
    pin,
    onOpen: (message) =>
      tasks.onRevealMessage(
        { kind: LINK_DESTINATION.MESSAGE, agentId: managerId, messageId: message.id },
        true,
      ),
    onOpenManager: () => tasks.agentView.onOpen(managerId),
    writerOf: (message) =>
      message.authorKind === MANAGER_CHAT_AUTHOR.AGENT
        ? {
            kind: FEED_WRITER.AGENT,
            subject:
              manager === undefined ? undefined : listedSubject(manager, agents.models, tasks.me),
            name: message.authorName,
            face: undefined,
            models: agents.models,
            onOpen: () => tasks.agentView.onOpen(managerId),
          }
        : {
            kind: FEED_WRITER.PERSON,
            who:
              message.authorUserId === null
                ? undefined
                : { userId: message.authorUserId, name: message.authorName },
          },
  };

  if (read.standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <TranscriptReadFailed
        failedWith={read.cause}
        agentId={managerId}
        onRetry={() => retry({ agentId: managerId })}
        centered
      />
    );
  }

  if (pins === undefined) return null;

  if (pins.length === 0) {
    return (
      <EmptyState icon={<GLYPH.PIN />} title={CHAT_PINS_TAB_WORDS.EMPTY_TITLE} replayUnmasked>
        {CHAT_PINS_TAB_WORDS.EMPTY}
      </EmptyState>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-page-measure flex-col gap-block-gap px-list-inset py-list-inset">
        <AgentPicturesProvider value={pictures}>
          {pins.map((message) => (
            <PinnedCard key={message.id} message={message} doors={doors} />
          ))}
        </AgentPicturesProvider>
      </div>
    </div>
  );
}
