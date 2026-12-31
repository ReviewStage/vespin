import {
  ATTACHMENT_VIEW,
  attachmentView,
  type FileChip,
  pictureFileName,
  sanitizeFileName,
} from "@repo/features/attachment-model";
import { isPlayedType } from "@repo/features/conversation-picture-wire";
import { fileMarkers } from "@repo/features/file-marker";
import { inboxCommentFiles, picturesDrawn } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  type InboxItem,
  type InboxMessage,
  knownOptionMedia,
  optionFileIds,
} from "@repo/features/inbox-wire";
import { CHAT_THREAD_LINE, type ChatAskResolve } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";
import type { PictureReader } from "../picture-query.js";
import type { AgentPictureDoor } from "./agent-pictures.js";
import { chatFileChips } from "./chat-file-chips.js";
import { agentMessageParts } from "./chat-message-body.js";
import { filesInWords, markedPictureFiles } from "./file-chips.js";
import { optionFileWords } from "./inbox-option-media.js";
import type { ThreadMedia } from "./thread-gallery.js";

function playedFirst<Each>(
  each: readonly Each[],
  mediaTypeOf: (one: Each) => string,
): readonly Each[] {
  const played = (one: Each) => isPlayedType(mediaTypeOf(one));

  return [...each.filter(played), ...each.filter((one) => !played(one))];
}

function isMedia(file: FileChip): boolean {
  return attachmentView(file) === ATTACHMENT_VIEW.IMAGE || isPlayedType(file.mediaType);
}

function oncePerMessage(media: readonly ThreadMedia[]): readonly ThreadMedia[] {
  const seen = new Set<string>();

  return media.filter(({ messageId, id }) => {
    const key = `${messageId}/${id}`;

    if (seen.has(key)) return false;
    seen.add(key);

    return true;
  });
}

function chatMessageMedia(
  message: ManagerChatLiveMessage,
  { owner, read }: Pick<AgentPictureDoor, "owner" | "read">,
): readonly ThreadMedia[] {
  const place = { messageId: message.id, owner, read, describes: true };

  const ofFiles = (files: readonly MessageFileChip[]) =>
    files.flatMap((file) =>
      isMedia(file)
        ? [
            {
              ...place,
              id: file.pictureId ?? file.url,
              file: {
                name: file.name,
                mediaType: file.mediaType,
                url: file.url,
                mediaId: file.pictureId,
                marks: file.marks,
              },
              comparison: file.wireComparison,
            },
          ]
        : [],
    );

  if (message.authorKind !== MANAGER_CHAT_AUTHOR.AGENT) {
    const { words, files } = markedPictureFiles(message.text, chatFileChips(message));
    const named = filesInWords(files, words);
    const beside = files.filter((file) => !named.includes(file));

    return ofFiles([...playedFirst(beside, (file) => file.mediaType), ...named]);
  }

  const { shown, files, placed } = agentMessageParts(message);

  const pictures = (placed?.ordered ?? playedFirst(shown, (each) => each.picture.mediaType)).map(
    ({ picture, name, caption }) => ({
      ...place,
      id: picture.id,
      file: {
        name: pictureFileName(caption === "" ? name : caption, picture.mediaType),
        mediaType: picture.mediaType,
        url: "",
        mediaId: picture.id,
        marks: picture.marks,
      },
      comparison: picture.comparison,
    }),
  );

  const others = ofFiles(playedFirst(files, (file) => file.mediaType));

  return placed === undefined ? [...pictures, ...others] : [...others, ...pictures];
}

type InboxFile = NonNullable<InboxMessage["files"]>[number];

function inboxFileMedia(
  item: Pick<InboxItem, "id">,
  message: InboxMessage,
  read: PictureReader,
): readonly ThreadMedia[] {
  const carried = optionFileIds(message.ask);
  const files = (message.files ?? []).filter((file) => !carried.has(file.attachmentId));
  const byId = new Map((message.files ?? []).map((file) => [file.attachmentId, file]));
  const { pictures } = inboxCommentFiles(files, message.text, item.id);

  const mediaOf = (
    file: Pick<InboxFile, "attachmentId" | "marks" | "comparison"> & {
      readonly mediaType: string | undefined;
    },
    name: string,
    alt: string,
  ): ThreadMedia => ({
    messageId: message.id,
    id: file.attachmentId,
    owner: item.id,
    read,
    file: {
      name,
      mediaType: file.mediaType,
      url: "",
      mediaId: file.attachmentId,
      alt: alt === "" ? undefined : alt,
      marks: file.marks,
    },
    comparison: file.comparison,
    describes: false,
  });

  const listed = (each: readonly InboxFile[]) =>
    each.map((file) => mediaOf(file, sanitizeFileName(file.name), file.name));

  const inlineIn = (words: string) =>
    picturesDrawn(words, item.id).map(({ at, attachmentId, alt, caption }) => {
      const file = byId.get(attachmentId);

      return {
        at,
        media:
          file === undefined
            ? mediaOf({ attachmentId, mediaType: undefined }, caption, alt)
            : mediaOf(file, pictureFileName(caption, file.mediaType), alt),
      };
    });

  if (message.author === INBOX_MESSAGE_AUTHOR.AGENT) {
    return [
      ...listed(playedFirst(pictures, (file) => file.mediaType)),
      ...inlineIn(message.text).map(({ media }) => media),
    ];
  }

  const marked = markedPictureFiles(message.text, pictures);
  const named = filesInWords(marked.files, marked.words);
  const beside = marked.files.filter((file) => !named.includes(file));

  const markers = fileMarkers(marked.words);

  const inWords = [
    ...inlineIn(marked.words),
    ...named.map((file) => ({
      at: markers.find((marker) => marker.name === file.name)?.start ?? 0,
      media: mediaOf(file, sanitizeFileName(file.name), file.name),
    })),
  ].toSorted((one, other) => one.at - other.at);

  return [
    ...listed(playedFirst(beside, (file) => file.mediaType)),
    ...inWords.map(({ media }) => media),
  ];
}

function askMedia(
  messageId: string,
  item: Pick<InboxItem, "id">,
  ask: InboxMessage["ask"],
  read: PictureReader,
): readonly ThreadMedia[] {
  if (ask === undefined || ask.type !== INBOX_ASK.DECIDE || !("options" in ask)) return [];

  return ask.options.flatMap((option) =>
    knownOptionMedia(option).flatMap((file, at): ThreadMedia[] => {
      if (file.type !== INBOX_OPTION_MEDIA.FILE) return [];
      const words = optionFileWords(option.label, file, at);

      return [
        {
          messageId,
          id: file.attachmentId,
          owner: item.id,
          read,
          file: {
            name: pictureFileName(words, file.mediaType),
            mediaType: file.mediaType,
            url: "",
            mediaId: file.attachmentId,
            alt: words,
            marks: file.marks,
          },
          describes: false,
        },
      ];
    }),
  );
}

export function itemThreadMedia(
  item: Pick<InboxItem, "id">,
  thread: readonly InboxMessage[],
  read: PictureReader,
): readonly ThreadMedia[] {
  return oncePerMessage(
    thread.flatMap((message) => [
      ...inboxFileMedia(item, message, read),
      ...askMedia(message.id, item, message.ask, read),
    ]),
  );
}

export type ThreadMediaLine =
  | { readonly kind: typeof CHAT_THREAD_LINE.CHAT; readonly message: ManagerChatLiveMessage }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.INBOX;
      readonly item: InboxItem;
      readonly message: InboxMessage;
    }
  | {
      readonly kind: typeof CHAT_THREAD_LINE.RESOLVED;
      readonly item: InboxItem;
      readonly resolve: Pick<ChatAskResolve, "note">;
    }
  | { readonly kind: typeof CHAT_THREAD_LINE.QUIET };

export function chatThreadMedia(
  lines: readonly ThreadMediaLine[],
  door: Pick<AgentPictureDoor, "owner" | "read">,
  asks:
    | {
        readonly byMessage: ReadonlyMap<string, InboxItem>;
        readonly inbox: { readonly images: { readonly read: PictureReader } };
      }
    | undefined,
): readonly ThreadMedia[] {
  const read = asks?.inbox.images.read;

  return oncePerMessage(
    lines.flatMap((line) => {
      if (line.kind === CHAT_THREAD_LINE.CHAT) {
        const { message } = line;
        const item = asks?.byMessage.get(message.id);
        const ask = item?.thread?.findLast((each) => each.ask !== undefined)?.ask;

        return [
          ...chatMessageMedia(message, door),
          ...(item === undefined || read === undefined
            ? []
            : askMedia(message.id, item, ask, read)),
        ];
      }

      if (line.kind === CHAT_THREAD_LINE.QUIET || read === undefined) return [];

      const message = line.kind === CHAT_THREAD_LINE.INBOX ? line.message : line.resolve.note;

      return message === undefined ? [] : inboxFileMedia(line.item, message, read);
    }),
  );
}
