import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { type CatchUpChat, catchUpChat, catchUpLines } from "@repo/features/catch-up-model";
import {
  INBOX_EARLIER_WORDS,
  inboxMemberName,
  SETTLED_DID,
  SETTLED_SAID,
  type SettledSaid,
} from "@repo/features/inbox-list-model";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import {
  CHAT_THREAD_LINE,
  type ChatAnswerShown,
  type ChatLineAnswer,
  chatAnswerShown,
  chatLineAnswer,
  chatLineSettled,
  chatResolveShown,
} from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { threadOlderBefore } from "@repo/features/manager-chat-thread-read";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { countWords } from "@repo/features/words";
import { writeViaOf } from "@repo/features/write-via";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  type CatchUpCard,
  type ChatAskMedia,
  type ChatCardPicture,
  chatAnswerParts,
  chatCardPictures,
  type MarkdownWordPicture,
  THREAD_MEDIA,
  type ThreadEvent,
  type ThreadMedia,
  type ThreadMessage,
} from "@repo/ui-native";
import { type ComponentProps, type ReactNode, useCallback, useMemo, useState } from "react";
import {
  useManagerChatThread,
  useManagerChatThreadRetry,
  useShownAgent,
  useThreadPaged,
} from "../agents/use-agent.js";
import { type ChatAskDrawing, useChatAskDrawing } from "../agents/use-chat-ask-drawing.js";
import { useMemberPictures } from "../member-pictures.js";
import type { RowMessageLinks } from "../screens/inbox-ask.js";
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

type Line = ReturnType<
  typeof catchUpLines<ThreadMessage, ChatAskDrawing["asks"][number]["item"]>
>[number];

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

function chatCardAnswer(
  answer: ChatAnswerShown | undefined,
  links: RowMessageLinks,
  media: (itemId: string) => ChatAskMedia,
): ReturnType<typeof chatAnswerParts> {
  if (answer === undefined) return {};
  const itemId = answer.ask?.itemId;
  const held = itemId === undefined ? undefined : media(itemId);
  const parts = chatAnswerParts(answer, links, held?.doors);

  return {
    ...parts,
    answered:
      held?.scope === undefined || parts.answered === undefined
        ? parts.answered
        : held.scope(parts.answered),
  };
}

export function useChatEarlier(
  item: InboxItem,
  own: readonly ThreadMessage[],
  readerId: string | undefined,
  agent: Pick<ThreadMessage["writer"], "name" | "harness" | "manager">,
  { repository, openLink }: RowMessageLinks,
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
  const messageIds = useMemo(() => new Set(messages.map(({ id }) => id)), [messages]);

  const earlierAsks = useMemo(
    () => read?.asks?.filter((ask) => messageIds.has(ask.key)),
    [read?.asks, messageIds],
  );

  const links = useMemo(() => ({ repository, openLink }), [repository, openLink]);

  const asked = useChatAskDrawing({
    agentId: chatThread === undefined ? undefined : agentId,
    thread: messageIds,
    threadAsks: earlierAsks,
    readerId,
    managerName: agent.name,
    links,
    shown: useShownAgent(agentId),
  });

  const lines = useMemo(
    () => catchUpLines(item.key, messages, own, asked.asks),
    [item.key, messages, own, asked.asks],
  );

  const placed = useMemo(
    () => new Map(messages.map((message) => [message.id, chatCardPictures(message)])),
    [messages],
  );

  const pictureIds = useMemo(
    () =>
      [...placed.values()].flatMap(({ pictures, wordPictures }) =>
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

  const person = (
    name: string,
    userId: string | undefined,
    via?: ThreadMessage["writer"]["via"],
  ): ThreadMessage["writer"] => ({
    name: userId === undefined ? name : inboxMemberName({ userId, name }, readerId),
    agent: false,
    id: userId,
    picture: pictureOf(userId),
    via,
    onOpen: writerOpen(agentId, { agent: false, userId }),
  });

  const manager: ThreadMessage["writer"] = {
    ...agent,
    agent: true,
    onOpen: writerOpen(agentId, { agent: true }),
  };

  const chatMessage = (line: ChatLineAnswer & { message: ManagerChatLiveMessage }) => {
    const { message } = line;
    const pictures = placed.get(message.id) ?? chatCardPictures(message);

    const parts = chatCardAnswer(chatAnswerShown(line), links, asked.chatAskMedia);

    const files =
      message.attachments.length - pictures.pictures.length - (pictures.wordPictures?.size ?? 0);

    return {
      id: message.id,
      writer:
        message.authorKind === MANAGER_CHAT_AUTHOR.AGENT
          ? manager
          : person(message.authorName, message.authorUserId ?? undefined, writeViaOf(message)),
      at: message.createdAt,
      words: pictures.words,
      typed: true,
      ...chatPictures(pictures, refOf, retry),
      pictureScope: scope,
      held: asked.chatAsk(message.id),
      heldMedia: asked.chatAskOptions(message.id),
      ...parts,
      stamp:
        parts.stamp ??
        (files > 0 ? { words: countWords(files, FILE_NOUN), ahead: false } : undefined),
      settles: chatLineSettled(line),
    };
  };

  const inboxMessage = (
    itemId: string,
    message: InboxMessage,
    settles?: SettledSaid,
  ): readonly ThreadMessage[] => {
    const parts = asked.inboxReply({ itemId, messageId: message.id });

    if (parts === undefined) return [];
    const { scope: drawnFrom } = asked.chatAskMedia(itemId);

    return [
      {
        ...parts,
        id: message.id,
        writer: person(message.member?.name ?? "", message.member?.userId, message.via),
        at: message.createdAt,
        answered:
          drawnFrom === undefined || parts.answered === undefined
            ? parts.answered
            : drawnFrom(parts.answered),
        settles,
      },
    ];
  };

  const resolvedEvent = ({
    item: askItem,
    thread: askThread,
    resolve,
  }: Extract<Line, { kind: typeof CHAT_THREAD_LINE.RESOLVED }>): ThreadEvent => {
    const shown = chatResolveShown(resolve, {
      agentName: agent.name,
      readerId,
      memberName: () => undefined,
    });

    return {
      ...shown,
      who: person(shown.who.name, resolve.closer?.userId),
      ask: chatCardAnswer(
        chatAnswerShown({ askItem, askThread, resolve, message: {} }),
        links,
        asked.chatAskMedia,
      ).answered,
    };
  };

  const laid: ThreadMessage[] = [];

  const follow = (event: ThreadEvent) => {
    const before = laid.pop();

    if (before !== undefined) laid.push({ ...before, after: [...(before.after ?? []), event] });
  };

  for (const line of lines) {
    switch (line.kind) {
      case CHAT_THREAD_LINE.CHAT:
        laid.push(
          "own" in line.message
            ? line.message.own
            : chatMessage({ ...chatLineAnswer(line), message: line.message }),
        );
        break;
      case CHAT_THREAD_LINE.INBOX:
        laid.push(...inboxMessage(line.item.id, line.message));
        break;
      case CHAT_THREAD_LINE.RESOLVED:
        if (line.resolve.note === undefined) follow(resolvedEvent(line));
        else laid.push(...inboxMessage(line.item.id, line.resolve.note, SETTLED_SAID.RESOLVED));
        break;
      case CHAT_THREAD_LINE.QUIET:
        follow({
          key: line.key,
          who: manager,
          did: SETTLED_DID[line.quiet.said],
          at: line.quiet.at,
          reason: line.quiet.why,
        });
        break;
    }
  }

  return {
    thread,
    messages: laid,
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
