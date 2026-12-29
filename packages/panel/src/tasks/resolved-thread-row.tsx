import { markersAsNames } from "@repo/features/file-marker";
import type { InboxItem } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  CHAT_THREAD_RESOLVE_WORDS,
  type ManagerChatLine,
  repliesWords,
  resolvedThreadsWords,
} from "@repo/features/manager-chat-view";
import { plainWords } from "@repo/features/plain-words";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  DISCLOSURE_TURN,
  DisclosureChevron,
  LineButton,
  OneLine,
  VisuallyHidden,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { actorName } from "../actor-model.js";
import { chatSlackAuthor, usePerson } from "../member-directory.js";
import { chatMessageBodyText } from "./chat-message-summary.js";

const ROW_CLASS =
  "ui-resolved-thread group/resolved -mx-ui-4 flex min-w-0 items-center gap-ui-4 rounded-ui-6 data-[open]:bg-message-open";

const MARK_CLASS =
  "inline-flex w-channel-avatar flex-none justify-center [&_svg]:size-caption-glyph";

const GROUPED_CLASS = "ml-channel-text min-w-0 pl-ui-16";

const REOPEN_CLASS =
  "flex-none opacity-0 transition-opacity duration-(--ui-duration-hover) group-hover/resolved:opacity-100 focus-within:opacity-100 no-hover:opacity-100";

export function ResolvedThreadRow({
  line,
  count,
  managerName,
  asks,
  grouped,
  open,
  onOpen,
  onReopen,
}: {
  line: ManagerChatLine;
  count: number;
  managerName: string;
  asks: readonly InboxItem[] | undefined;
  grouped: boolean;
  open: boolean;
  onOpen: () => void;
  onReopen: () => void;
}): React.JSX.Element {
  const { message } = line;

  const sender = usePerson(
    message.authorUserId === null
      ? undefined
      : { userId: message.authorUserId, name: message.authorName },
    chatSlackAuthor(message),
  );

  const name = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT ? managerName : actorName(sender);

  const row = (
    <div className={ROW_CLASS} data-message-id={message.id} data-open={open ? "" : undefined}>
      <LineButton aria-expanded={open} onClick={onOpen}>
        {grouped ? null : (
          <span className={MARK_CLASS}>
            <GLYPH.RESOLVED aria-hidden="true" />
            <VisuallyHidden>{CHAT_THREAD_RESOLVE_WORDS.RESOLVED}</VisuallyHidden>
          </span>
        )}
        <OneLine className="min-w-0">
          <ReplayPrivate>
            {`${name}: ${plainWords(markersAsNames(chatMessageBodyText(message, asks)))}`}
          </ReplayPrivate>
        </OneLine>
        <span className="flex-none">{repliesWords(count)}</span>
      </LineButton>
      <span className={REOPEN_CLASS}>
        <Button size={BUTTON_SIZE.COMPACT} variant={BUTTON_VARIANT.QUIET} onClick={onReopen}>
          {CHAT_THREAD_RESOLVE_WORDS.REOPEN_SHORT}
        </Button>
      </span>
    </div>
  );

  return grouped ? <div className={GROUPED_CLASS}>{row}</div> : row;
}

export function ResolvedThreadsFold({
  count,
  open,
  onToggle,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <div className={ROW_CLASS}>
      <LineButton aria-expanded={open} onClick={onToggle}>
        <span className={MARK_CLASS}>
          <GLYPH.RESOLVED aria-hidden="true" />
        </span>
        <span>{resolvedThreadsWords(count)}</span>
        <DisclosureChevron open={open} turn={DISCLOSURE_TURN.DOWN} />
      </LineButton>
    </div>
  );
}
