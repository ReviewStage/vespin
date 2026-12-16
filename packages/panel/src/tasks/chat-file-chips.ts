import type { ShownPicture } from "@repo/features/agent-pictures-model";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessageFileChip } from "@repo/features/message-files";

const NONE_SHOWN: readonly ShownPicture[] = [];

export function chatFileChips(
  message: ManagerChatLiveMessage,
  shown: readonly ShownPicture[] = NONE_SHOWN,
): readonly MessageFileChip[] {
  const drawn = new Set(
    shown.flatMap((each) => (each.picture === undefined ? [] : [each.picture.id])),
  );

  return message.attachments.flatMap((file): MessageFileChip[] => {
    if (!("id" in file)) return [{ name: file.name, mediaType: file.mediaType, url: file.url }];

    if (drawn.has(file.id)) return [];
    const name = file.name ?? file.caption ?? file.mediaType;

    return [
      {
        name,
        mediaType: file.mediaType,
        url: "",
        pictureId: file.id,
        ...(file.marks === undefined ? undefined : { marks: file.marks }),
        ...(file.comparison === undefined ? undefined : { wireComparison: file.comparison }),
      },
    ];
  });
}
