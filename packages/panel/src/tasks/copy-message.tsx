import { REWIND_ACTION, type RewindAction } from "@repo/features/agent-rewind-model";
import { fileMarkers, unescapedMarkers } from "@repo/features/file-marker";
import { BUTTON_SIZE, CopyButton, HeldMessageAction, MessageActions } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { LinkIcon } from "lucide-react";
import { type ReactNode, useContext } from "react";
import { MessageAction } from "../ai-elements/message.js";
import { useSideBundles } from "../bundle-loader.js";
import { copyRichThroughShell, copyThroughShell, LINK_COPY } from "../copy-feedback.js";
import { useCopyLink } from "../copy-link-item.js";
import type { CopiedFile, DescriptionEditorModule } from "../description-editor/contract.js";
import { copiedFileOf } from "../description-editor/copied-files.js";
import { type WordFiles, WordFilesContext } from "./file-chips.js";
import { ForkMessageAction } from "./fork-action.js";
import { useMessagePlace } from "./message-links.js";
import { EditMessageAction, RevertMessageAction } from "./rewind-action.js";

const COPY_WHAT = "message";

function carriedFiles(
  words: string,
  files: Pick<WordFiles, "file"> | undefined,
): ReadonlyMap<string, CopiedFile> {
  return new Map(
    fileMarkers(words).flatMap((marker): [string, CopiedFile][] => {
      const file = copiedFileOf(files?.file(marker.name)?.url ?? null);

      return file === undefined ? [] : [[marker.name, file]];
    }),
  );
}

export function useMessageCopy(
  given?: Pick<WordFiles, "file"> | undefined,
): (words: string) => Promise<void> {
  const around = useContext(WordFilesContext);
  const files = given ?? around;
  const client = useQueryClient();
  const { descriptionEditor } = useSideBundles();

  return (words) => {
    const carried = carriedFiles(words, files);

    if (carried.size === 0) return copyThroughShell(unescapedMarkers(words));

    const write = (editor: DescriptionEditorModule) =>
      copyRichThroughShell(editor.messageClipboard(words, carried));

    const landed = client.getQueryData(descriptionEditor.queryKey);

    return landed === undefined
      ? client.ensureQueryData(descriptionEditor).then(write)
      : write(landed);
  };
}

export function CopyMessageAction({
  words,
  copyable = true,
  messageId,
  forkable = false,
  lead,
  rewind,
}: {
  words: string;
  copyable?: boolean;
  messageId?: string | undefined;
  forkable?: boolean;
  lead?: ReactNode;
  rewind?: RewindAction | undefined;
}): ReactNode {
  const place = useMessagePlace(messageId ?? "");
  const copyLink = useCopyLink();
  const copy = useMessageCopy();

  return (
    <MessageActions>
      {lead}
      {copyable ? (
        <HeldMessageAction>
          <CopyButton text={words} what={COPY_WHAT} copy={copy} size={BUTTON_SIZE.COMPACT} />
        </HeldMessageAction>
      ) : null}
      {messageId === undefined || place === undefined || copyLink === undefined ? null : (
        <MessageAction
          label={LINK_COPY.LABEL}
          tooltip={LINK_COPY.LABEL}
          onClick={() => copyLink(place)}
        >
          <LinkIcon />
        </MessageAction>
      )}
      {!forkable || messageId === undefined ? null : (
        <ForkMessageAction messageId={messageId} words={words} />
      )}
      {rewind === undefined || messageId === undefined ? null : rewind === REWIND_ACTION.REVERT ? (
        <RevertMessageAction messageId={messageId} />
      ) : (
        <EditMessageAction messageId={messageId} />
      )}
    </MessageActions>
  );
}
