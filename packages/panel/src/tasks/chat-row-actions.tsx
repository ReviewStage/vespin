import { answerEditOf } from "@repo/features/inbox-settled-asks";
import type { ChatLineAnswer } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { ReactNode } from "react";
import {
  type ChatMessageActions,
  type MessageOffers,
  useChatMarkOffers,
  useMessageActions,
} from "./chat-message-actions.js";
import { useChatAsks } from "./manager-chat-ask.js";
import { AnswerEditField, type ChatEdit, ChatEditField } from "./manager-chat-edit.js";
import type { ChatPin } from "./manager-chat-pins.js";
import type { ChatReact } from "./manager-chat-reactions.js";

export interface ChatRowOffers
  extends Omit<MessageOffers, "words" | "files" | "reactions" | "pin" | "onEdit" | "raw"> {
  readonly agentId: string;
  readonly message: ManagerChatLiveMessage;
  readonly answer: ChatLineAnswer;
  readonly readerId: string | undefined;
  readonly edit: ChatEdit;
  readonly react?: ChatReact | undefined;
  readonly pin?: ChatPin | undefined;
}

export interface ChatRowActions extends ChatMessageActions {
  readonly editor: ReactNode | undefined;
}

function ChatRowEditor({
  message,
  answer,
  edit,
}: {
  message: ManagerChatLiveMessage;
  answer: ChatLineAnswer;
  edit: ChatEdit;
}): React.JSX.Element {
  const answerEdit = answerEditOf(answer.askThread ?? [], message.answers ?? undefined);

  return answerEdit === undefined ? (
    <ChatEditField
      messageId={message.id}
      words={message.text}
      box={edit.box}
      onSave={(text) => edit.onSave(message.id, text, message.text)}
      onCancel={edit.onClose}
    />
  ) : (
    <AnswerEditField
      messageId={message.id}
      itemId={answer.askItem?.id}
      words={message.text}
      box={edit.box}
      edit={answerEdit}
      title={answer.askItem?.title}
      onSave={(text, answers) => edit.onSave(message.id, text, message.text, answers)}
      onCancel={edit.onClose}
    />
  );
}

export function useChatRowActions({
  agentId,
  message,
  answer,
  readerId,
  edit,
  react,
  pin,
  ...offers
}: ChatRowOffers): ChatRowActions {
  const marks = useChatMarkOffers(message, react, pin);
  const own = message.authorUserId !== null && message.authorUserId === readerId;
  const askItem = useChatAsks()?.byMessage.get(message.id);

  const actions = useMessageActions({
    ...offers,
    words: message.text,
    ...marks,
    onEdit: own ? () => edit.onOpen(message.id) : undefined,
    raw: {
      text: message.text,
      pictures: message.attachments,
      askItem,
      versions: message.editedAt === null ? undefined : { agentId, message },
      sent:
        message.authorKind === MANAGER_CHAT_AUTHOR.PERSON
          ? { agentId, messageId: message.id }
          : undefined,
    },
  });

  if (!own || edit.editing !== message.id) return { ...actions, editor: undefined };

  return {
    bar: null,
    contextMenu: undefined,
    held: false,
    menu: actions.menu,
    editor: <ChatRowEditor message={message} answer={answer} edit={edit} />,
  };
}
