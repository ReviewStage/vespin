import {
  CHAT_ASK_QUIET,
  type ChatAskQuietKind,
  type ChatAskQuietShown,
} from "@repo/features/manager-chat-ask";
import { type ReactNode, useState } from "react";
import { CircleSlashIcon, GLYPH } from "../../icons/icons.js";
import { ShowMoreRow } from "../show-more-row/show-more-row.js";
import { TIME_LOOK, Time } from "../time/time.js";

const PART = " · ";

const GLYPHS = {
  [CHAT_ASK_QUIET.WITHDRAWN]: <GLYPH.WITHDRAWN aria-hidden="true" />,
  [CHAT_ASK_QUIET.CLOSED]: <CircleSlashIcon aria-hidden="true" />,
  [CHAT_ASK_QUIET.REPLACED]: <GLYPH.REPLACED aria-hidden="true" />,
} as const satisfies Record<ChatAskQuietKind, ReactNode>;

function AskEventLine({ line }: { line: ChatAskQuietShown }): React.JSX.Element {
  return (
    <li
      className="ui-ask-event flex min-w-0 items-center gap-icon-gap-compact text-caption text-muted-foreground"
      data-ask-event={line.kind}
    >
      <span className="inline-flex size-ui-12 flex-none [&>svg]:size-ui-12" aria-hidden="true">
        {GLYPHS[line.kind]}
      </span>
      <span className="min-w-0 wrap-anywhere">
        {line.words}
        {line.reason === undefined ? null : `${PART}${line.reason}`}
        {PART}
        <Time at={line.at} look={TIME_LOOK.DAY} />
      </span>
    </li>
  );
}

export function AskEventLines({
  lines,
}: {
  lines: readonly ChatAskQuietShown[];
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const latest = lines.at(-1);

  if (latest === undefined) return null;
  const earlier = lines.slice(0, -1);

  return (
    <div className="ui-ask-events flex min-w-0 gap-ui-8 py-ui-4" data-ask-events="">
      <span className="w-channel-avatar flex-none" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col">
        <ul className="m-0 flex min-w-0 list-none flex-col gap-tight-gap p-0">
          {(open ? lines : [latest]).map((line) => (
            <AskEventLine key={line.key} line={line} />
          ))}
        </ul>
        <ShowMoreRow more={earlier.length} shown={open} onToggle={() => setOpen(!open)} />
      </div>
    </div>
  );
}
