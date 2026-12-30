import { NOT_HEARD_BACK } from "@repo/features/agent-refusal-words";
import type { ManagerChatRefusal, ManagerChatSending } from "@repo/features/agent-view";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient } from "@repo/host/contract";
import { BUZZ } from "@repo/ui-native/haptics-model";
import { sentPictures } from "@repo/ui-native/sent-pictures-model";
import { onAccountEnd } from "../account-session.js";
import type { HeldPicture } from "../use-attached-pictures.js";
import type { Write } from "../use-write.js";

export interface Sent {
  readonly id: string;
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
}

export const heldSends = sentPictures<Sent>();

onAccountEnd(() => heldSends.clear());

interface ChatAgain {
  readonly acts: Pick<ActPortClient, typeof ACT_KIND.AGENTS_CHAT_SEND>;
  readonly write: Write;
  readonly refusedWords: (refused: ManagerChatRefusal) => string;
  readonly inPlace: (words: string) => void;
}

export function sendChatAgain(
  { acts, write, refusedWords, inPlace }: ChatAgain,
  agentId: string,
  line: Pick<ManagerChatSending, "clientKey" | "text" | "attachments" | "threadRoot">,
): Promise<boolean> {
  return write(
    () =>
      acts[ACT_KIND.AGENTS_CHAT_SEND]({
        agentId,
        text: line.text,
        clientKey: line.clientKey,
        ...(line.attachments === undefined ? undefined : { attachments: line.attachments }),
        ...(line.threadRoot === undefined ? undefined : { threadRoot: line.threadRoot }),
        retry: true,
      }),
    {
      went: BUZZ.LIGHT,
      inPlace,
      done: () => heldSends.delete(line.clientKey),
      refused: (answer) => ("failure" in answer ? refusedWords(answer) : undefined),
      unanswered: NOT_HEARD_BACK,
    },
  );
}
