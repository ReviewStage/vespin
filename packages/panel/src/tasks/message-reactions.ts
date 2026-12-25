import { type MessageReactions, NO_MESSAGE_REACTIONS } from "@repo/features/message-reactions";
import { createContext } from "react";

export const MessageReactionsOn = createContext<MessageReactions>(NO_MESSAGE_REACTIONS);
