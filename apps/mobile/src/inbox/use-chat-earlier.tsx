import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { type CatchUpChat, catchUpChat } from "@repo/features/catch-up-model";
import { INBOX_EARLIER_WORDS, inboxMemberName } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { chatAnswerShown } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { threadOlderBefore } from "@repo/features/manager-chat-thread-read";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { countWords } from "@repo/features/words";
import { writeViaOf } from "@repo/features/write-via";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  type CatchUpCard,
  type ChatCardPicture,
  chatCardPictures,
  type MarkdownWordPicture,
  THREAD_MEDIA,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { type ComponentProps, type ReactNode, useCallback, useMemo, useState } from "react";
import {
  useManagerChatThread,
  useManagerChatThreadRetry,
  useThreadPaged,
} from "../agents/use-agent.js";
import { useMemberPictures } from "../member-pictures.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import { useManagerThreads } from "./use-manager-threads.js";
import { useWriterOpen } from "./writer-open.js";

type OlderLine = ComponentProps<typeof CatchUpCard>["older"];

interface ChatEarlier {
  readonly thread: CatchUpChat;
  readonly messages: readonly ThreadMessage[];
  readonly older: OlderLine;
}

const FILE_NOUN = { one: "file", many: "files" } as const;

const NO_CHAT: CatchUpChat["messages"] = [];

function doNothing(): void {}

function chatPictureMedia(
  picture: ChatCardPicture,
  refOf: ReturnType<typeof usePictures>["refOf"],
  retry: ReturnType<typeof usePictures>["retry"],
): Extract<ThreadMedia, { readonly kind: typeof THREAD_MEDIA.PICTURE }> {
  const { key, source, alt, caption, at, size } = picture;
  const { pictureId } = source;

  return pictureId === undefined
    ? { kind: THREAD_MEDIA.PICTURE, key, source: source.url, alt, caption, at, size }
    : {
        kind: THREAD_MEDIA.PICTURE,
        key,
        source: refOf(pictureId),
        onRetry: () => retry(pictureId),
        alt,
        caption,
        at,
        size,
      };
}

function chatPictures(
  placed: ReturnType<typeof chatCardPictures>,
  refOf: ReturnType<typeof usePictures>["refOf"],
  retry: ReturnType<typeof usePictures>["retry"],
): Pick<ThreadMessage, "media" | "wordPictures" | "wordPicture"> {
  const { wordPictures } = placed;

  const wordPicture = (name: string): MarkdownWordPicture | undefined => {
    const picture = wordPictures?.get(name);

    if (picture === undefined) return undefined;
    const { source, onRetry } = chatPictureMedia(picture, refOf, retry);

    return { source, onRetry };
  };

  return {
    media: placed.pictures.map((picture) => chatPictureMedia(picture, refOf, retry)),
    wordPictures,
    wordPicture,
  };
}

export function useChatEarlier(
  item: InboxItem,
  readerId: string | undefined,
  agent: Pick<ThreadMessage["writer"], "name" | "harness" | "manager">,
): ChatEarlier | undefined {
  const { agentId, chatThread } = item;
  const pictureOf = useMemberPictures();
  const writerOpen = useWriterOpen();
  const { page } = useManagerThreads(chatThread !== undefined);
  const held = useManagerChatThread(agentId, chatThread);
  const retryRead = useManagerChatThreadRetry(agentId, chatThread ?? "");
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const { read, ask } = useThreadPaged(agentId, chatThread ?? "", heldValue(held));

  const thread = useMemo(
    () =>
      catchUpChat(
        item,
        page?.threads.find((each) => each.agentId === agentId && each.rootId === chatThread),
        read,
      ),
    [item, page?.threads, agentId, chatThread, read],
  );

  const messages = thread?.messages ?? NO_CHAT;

  const placed = useMemo(
    () => messages.map((message) => ({ message, pictures: chatCardPictures(message) })),
    [messages],
  );

  const pictureIds = useMemo(
    () =>
      placed.flatMap(({ pictures: { pictures, wordPictures } }) =>
        [...pictures, ...(wordPictures?.values() ?? [])].flatMap(
          ({ source }) => source.pictureId ?? [],
        ),
      ),
    [placed],
  );

  const { refOf, retry } = usePictures(PICTURE_OWNER.AGENT, agentId, pictureIds);
  const before = threadOlderBefore(read);

  const loadOlder = useCallback(() => {
    if (chatThread === undefined || before === undefined || olderBusy) return;
    setOlderBusy(true);
    setOlderFailed(false);
    ask(before)
      .then(
        (answer) => setOlderFailed("failure" in answer),
        () => setOlderFailed(true),
      )
      .finally(() => setOlderBusy(false));
  }, [ask, chatThread, before, olderBusy]);

  if (thread === undefined) return undefined;
  const readFailed = held.standing === HELD_STANDING.NEVER_FAILED;
  const failed = readFailed || olderFailed;

  const scope = (drawn: ReactNode) => (
    <PicturesProvider
      owner={PICTURE_OWNER.AGENT}
      ownerId={agentId}
      kind={PRODUCT_PICTURE_KIND.AGENT}
    >
      {drawn}
    </PicturesProvider>
  );

  return {
    thread,
    messages: placed.map(({ message, pictures }): ThreadMessage => {
      const byAgent = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
      const userId = message.authorUserId ?? undefined;
      const onOpen = writerOpen(agentId, { agent: byAgent, userId });

      const answered = chatAnswerShown({ message });

      const files =
        message.attachments.length - pictures.pictures.length - (pictures.wordPictures?.size ?? 0);

      return {
        id: message.id,
        writer: byAgent
          ? { ...agent, agent: true, onOpen }
          : {
              name:
                userId === undefined
                  ? message.authorName
                  : inboxMemberName({ userId, name: message.authorName }, readerId),
              agent: false,
              id: userId,
              picture: pictureOf(userId),
              via: writeViaOf(message),
              onOpen,
            },
        at: message.createdAt,
        words: pictures.words,
        typed: true,
        ...chatPictures(pictures, refOf, retry),
        pictureScope: scope,
        stamp:
          answered?.stamp ??
          (files > 0 ? { words: countWords(files, FILE_NOUN), ahead: false } : undefined),
        values: answered?.values,
      };
    }),
    older: thread.gap
      ? {
          words: failed
            ? INBOX_EARLIER_WORDS.EARLIER_NOT_READ
            : olderBusy || read === undefined
              ? INBOX_EARLIER_WORDS.READING_EARLIER
              : INBOX_EARLIER_WORDS.EARLIER_MESSAGES,
          failed,
          onShown: failed ? doNothing : loadOlder,
          onRetry: readFailed ? retryRead : loadOlder,
        }
      : undefined,
  };
}
