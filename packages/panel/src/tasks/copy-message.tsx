import { REWIND_ACTION, type RewindAction } from "@repo/features/agent-rewind-model";
import { fileMarkers } from "@repo/features/file-marker";
import {
  BUTTON_SIZE,
  CopyButton,
  HeldMessageAction,
  MessageActions,
  MoreButton,
  moreLabel,
  useMenu,
} from "@repo/ui";
import { HashIcon, LinkIcon, TypeIcon } from "@repo/ui/icons";
import { type ReactNode, useContext } from "react";
import { MessageAction } from "../ai-elements/message.js";
import {
  copyRichThroughShell,
  copyThroughShell,
  LINK_COPY,
  useMenuCopy,
} from "../copy-feedback.js";
import { useCopyLink } from "../copy-link-item.js";
import type { CopiedFile } from "../description-editor/contract.js";
import { copiedFileOf } from "../description-editor/copied-files.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { messageFormatted, messageMarkdown, messagePlainText } from "../message-clipboard.js";
import { type WordFiles, WordFilesContext } from "./file-chips.js";
import { ForkMessageAction } from "./fork-action.js";
import { useMessagePlace } from "./message-links.js";
import { EditMessageAction, RevertMessageAction } from "./rewind-action.js";

const COPY_WHAT = "message";

const MESSAGE_THING = "Message";

const COPY_AS_WORDS = {
  PLAIN: "Copy as plain text",
  MARKDOWN: "Copy as Markdown",
  PLAIN_COPIED: "Copied as plain text",
  MARKDOWN_COPIED: "Copied as Markdown",
} as const;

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

  return (words) => copyRichThroughShell(messageFormatted(words, carriedFiles(words, files)));
}

export function useCopyAsItems(): (words: string) => MenuAction[] {
  const menuCopy = useMenuCopy();

  return (words) => [
    {
      label: COPY_AS_WORDS.PLAIN,
      icon: <TypeIcon aria-hidden="true" />,
      onSelect: () =>
        menuCopy(() => copyThroughShell(messagePlainText(words)), COPY_AS_WORDS.PLAIN_COPIED),
    },
    {
      label: COPY_AS_WORDS.MARKDOWN,
      icon: <HashIcon aria-hidden="true" />,
      onSelect: () =>
        menuCopy(() => copyThroughShell(messageMarkdown(words)), COPY_AS_WORDS.MARKDOWN_COPIED),
    },
  ];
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
  const copyAsItems = useCopyAsItems();
  const more = useMenu(true);

  return (
    <MessageActions held={more.open !== undefined}>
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
      {copyable ? (
        <HeldMessageAction>
          <MoreButton thing={MESSAGE_THING} size={BUTTON_SIZE.COMPACT} {...more.trigger()} />
        </HeldMessageAction>
      ) : null}
      {!copyable || more.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(MESSAGE_THING)}
          menu={more.drawn}
          groups={[copyAsItems(words)]}
          replayUnmasked
          onClose={more.close}
        />
      )}
    </MessageActions>
  );
}
