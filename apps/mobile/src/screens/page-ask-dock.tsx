import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { CHAT_PIECE, chatPieces } from "@repo/features/chat-picture-places";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { inboxAttachmentOf, inboxPictureDestination } from "@repo/features/inbox-attachment-link";
import { inboxAskingThread } from "@repo/features/inbox-digest";
import { FEED_NEED, FEED_NEED_WORDS } from "@repo/features/inbox-feed-model";
import {
  holderRepository,
  holderWorkspaceId,
  INBOX_MEDIA,
  inboxThreadMessages,
} from "@repo/features/inbox-list-model";
import { INBOX_ASK, type InboxItem, type InboxMessage, openAskOf } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskOf, managerAskMessage } from "@repo/features/manager-chat-ask";
import type { ManagerThreadMessage } from "@repo/features/manager-threads-live";
import { agentName as agentNameOf, providerOf } from "@repo/features/model-label";
import {
  chatMessageIn,
  messageNamesPage,
  PAGE_ASK_WORDS,
  pageAskRowOf,
} from "@repo/features/page-ask";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { storedTitle } from "@repo/features/plain-words";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_ATTENTION } from "@repo/host/inbox-rows";
import {
  DockedTray,
  Markdown,
  type PictureRef,
  PictureSet,
  type SetPicture,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useShownAgent } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { messageFiles, messagesMedia, useOpenThreadOnWeb } from "../inbox/message-files.js";
import { type InboxThreadHeld, useInboxThread, useThreadMedia } from "../inbox/use-inbox.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { useOpenLink } from "../open-link.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { PicturesProvider, usePictures } from "../use-pictures.js";
import { InboxItemBox } from "./inbox-item-box.js";

const UNLISTED_AGENT = "Agent";

const TRAY_WORDS = {
  reason: FEED_NEED_WORDS[FEED_NEED.ASK],
  open: PAGE_ASK_WORDS.OPEN,
  close: PAGE_ASK_WORDS.CLOSE,
} as const;

type ManagerChatPicture = Extract<
  ManagerThreadMessage["attachments"][number],
  { readonly id: string }
>;

function isManagerPicture(
  attachment: ManagerThreadMessage["attachments"][number],
): attachment is ManagerChatPicture {
  return (
    "id" in attachment &&
    !isVideoType(attachment.mediaType) &&
    !isAudioType(attachment.mediaType) &&
    attachment.mediaType.startsWith("image/")
  );
}

function ManagerAskContext({
  agentId,
  said,
  repository,
  onOpenLink,
}: {
  readonly agentId: string;
  readonly said: ManagerThreadMessage;
  readonly repository: string | null;
  readonly onOpenLink: (address: string) => void;
}) {
  const imageAttachments = useMemo(
    () => said.attachments.filter(isManagerPicture),
    [said.attachments],
  );

  const pictureIds = useMemo(() => imageAttachments.map((each) => each.id), [imageAttachments]);

  const pictures = usePictures(PICTURE_OWNER.AGENT, agentId, pictureIds);

  const pieces = useMemo(
    () => chatPieces(said.text, imageAttachments, (each) => each.at),
    [said.text, imageAttachments],
  );

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.AGENT}
      ownerId={agentId}
      kind={PRODUCT_PICTURE_KIND.AGENT}
    >
      <View>
        {pieces.map((piece, index) =>
          piece.kind === CHAT_PIECE.WORDS ? (
            <Markdown
              key={`words-${String(index)}`}
              words={piece.text}
              typed
              repository={repository}
              onOpenLink={onOpenLink}
            />
          ) : (
            <PictureSet
              key={`pictures-${String(index)}`}
              pictures={piece.pictures.map(
                (each): SetPicture => ({
                  key: each.id,
                  source: pictures.refOf(each.id),
                  alt: each.caption ?? each.name ?? "",
                  size:
                    each.width !== undefined && each.height !== undefined
                      ? { width: each.width, height: each.height }
                      : undefined,
                  onRetry: () => pictures.retry(each.id),
                }),
              )}
            />
          ),
        )}
      </View>
    </PicturesProvider>
  );
}

function InboxAskContext({
  item,
  message,
  asker,
  readerId,
  workspaceId,
  taskId,
  repository,
  onOpenLink,
}: {
  readonly item: InboxItem;
  readonly message: InboxMessage;
  readonly asker: string;
  readonly readerId: string | undefined;
  readonly workspaceId: string;
  readonly taskId: string | undefined;
  readonly repository: string | null;
  readonly onOpenLink: (address: string) => void;
}) {
  const [shown] = useMemo(
    () => inboxThreadMessages({ ...item, thread: [message] }, asker, readerId),
    [item, message, asker, readerId],
  );

  const media = useMemo(() => (shown === undefined ? [] : messagesMedia([shown])), [shown]);
  const files = useThreadMedia(item.id, media);
  const openThreadOnWeb = useOpenThreadOnWeb(workspaceId);

  const parts = useMemo(
    () =>
      shown === undefined
        ? undefined
        : messageFiles(shown, files, () => openThreadOnWeb({ taskId, itemId: item.id })),
    [shown, files, openThreadOnWeb, taskId, item.id],
  );

  if (shown === undefined || parts === undefined) return null;

  const pictures: readonly SetPicture[] = parts.media.flatMap((each) =>
    each.kind === INBOX_MEDIA.PICTURE
      ? [
          {
            key: each.key,
            source: each.source,
            alt: each.alt,
            size: each.size,
            onRetry: each.onRetry,
          },
        ]
      : [],
  );

  const pictureSource = (written: string): PictureRef | null | undefined => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    return named === undefined || named.itemId !== item.id
      ? written
      : files.sourceOf(named.attachmentId);
  };

  const pictureSize = (written: string) => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    return named === undefined || named.itemId !== item.id
      ? undefined
      : files.pictureSizes.get(named.attachmentId);
  };

  const retryPicture = (written: string) => {
    const named = inboxAttachmentOf(inboxPictureDestination(written));

    if (named !== undefined && named.itemId === item.id) files.retry(named.attachmentId);
  };

  return (
    <PicturesProvider
      owner={PICTURE_OWNER.INBOX}
      ownerId={item.id}
      kind={PRODUCT_PICTURE_KIND.INBOX}
    >
      <View>
        {pictures.length === 0 ? null : <PictureSet pictures={pictures} />}
        {shown.words === "" ? null : (
          <Markdown
            words={shown.words}
            typed
            repository={repository}
            onOpenLink={onOpenLink}
            wordPicture={parts.wordPicture}
            pictureSource={pictureSource}
            pictureSize={pictureSize}
            onRetryPicture={retryPicture}
          />
        )}
      </View>
    </PicturesProvider>
  );
}

function PageAskTrayLoaded({
  listed,
  readerId,
  pageId,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly pageId: string;
}) {
  const [open, setOpen] = useState(false);
  const { item } = listed;
  const agent = useShownAgent(item.agentId);
  const chatId = managerAskMessage(item, agent?.kind);
  const managerThreads = useManagerThreads(chatId !== undefined);
  const workspaceId = holderWorkspaceId(listed.holder);
  const openLink = useOpenLink(workspaceId);

  const asked = chatAskOf(item, readerId);
  const message = openAskOf(inboxAskingThread(item))?.message;

  if (
    asked?.kind !== CHAT_ASK.READER ||
    asked.ask.type === INBOX_ASK.SETUP ||
    message === undefined ||
    !messageNamesPage(message, pageId)
  ) {
    return null;
  }

  const asker = agent === undefined ? UNLISTED_AGENT : agentNameOf(agent);

  const face =
    agent?.face ?? ("agent" in listed.holder ? listed.holder.agent.face : undefined) ?? undefined;

  const harness = agent === undefined ? undefined : providerOf(agent.model);
  const repository = holderRepository(listed.holder);
  const taskId = "task" in listed.holder ? listed.holder.task.id : undefined;

  const said =
    chatId === undefined
      ? undefined
      : chatMessageIn(managerThreads.page?.threads ?? [], item.agentId, chatId);

  const context =
    said !== undefined ? (
      <ManagerAskContext
        agentId={item.agentId}
        said={said}
        repository={repository}
        onOpenLink={openLink}
      />
    ) : (
      <InboxAskContext
        item={item}
        message={message}
        asker={asker}
        readerId={readerId}
        workspaceId={workspaceId}
        taskId={taskId}
        repository={repository}
        onOpenLink={openLink}
      />
    );

  return (
    <LinkWorkspace id={workspaceId}>
      <DockedTray
        words={TRAY_WORDS}
        place={{ label: asker, face, harness }}
        summary={storedTitle(item.title)}
        open={open}
        onOpenChange={setOpen}
        context={context}
      >
        <InboxItemBox listed={listed} readerId={readerId} agentName={asker} inCard />
      </DockedTray>
    </LinkWorkspace>
  );
}

function PageAskTray({ itemId, pageId }: { readonly itemId: string; readonly pageId: string }) {
  const { listed, readerId } = useInboxThread(itemId);

  if (listed === undefined) return null;

  return <PageAskTrayLoaded listed={listed} readerId={readerId} pageId={pageId} />;
}

export function PageAskDock({
  workspaceId,
  pageId,
  chosen,
}: {
  readonly workspaceId: string | undefined;
  readonly pageId: string;
  readonly chosen?: string | undefined;
}) {
  const { groups } = useInboxGroupsRead(workspaceId, INBOX_ATTENTION);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const matched = useMemo(() => {
    const rows = groups.flatMap((group) => group.items);

    return pageAskRowOf({ rows, pageId, readerId, chosen });
  }, [groups, pageId, readerId, chosen]);

  if (matched === undefined) return null;

  return <PageAskTray key={matched.id} itemId={matched.id} pageId={pageId} />;
}
