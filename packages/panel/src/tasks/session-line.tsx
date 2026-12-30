import { compactedWords, movedWords, NEW_SESSION_WORDS } from "@repo/features/agent-notice-words";
import {
  DISCLOSURE_BODY,
  Disclosure,
  DisclosureBody,
  GLYPH_INK,
  GlyphSlot,
  NOTE_LINE_LOOK,
  NoteLine,
  Tooltip,
  TraceCollapsibleTrigger,
  TraceLine,
  useDisclosureState,
} from "@repo/ui";
import { GLYPH, ICON_SIZE } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { CompactedNotice } from "@repo/wire/ui-messages";

export function CompactedLine({ notice }: { notice: CompactedNotice }): React.JSX.Element {
  return (
    <NoteLine look={NOTE_LINE_LOOK.STEP} glyph={<GLYPH.COMPACT />} data-compacted="">
      {compactedWords(notice)}
    </NoteLine>
  );
}

export function MovedLine({ to }: { to: string | undefined }): React.JSX.Element {
  return (
    <NoteLine look={NOTE_LINE_LOOK.STEP} glyph={<GLYPH.MOVE />} data-agent-moved="">
      <ReplayPrivate>{movedWords(to)}</ReplayPrivate>
    </NoteLine>
  );
}

export function FolderFallbackLine({ words }: { words: string }): React.JSX.Element {
  return (
    <NoteLine look={NOTE_LINE_LOOK.STEP} glyph={<GLYPH.HOST />} data-folder-fallback="">
      <ReplayPrivate>{words}</ReplayPrivate>
    </NoteLine>
  );
}

export function NewSessionLine(): React.JSX.Element {
  return (
    <NoteLine look={NOTE_LINE_LOOK.STEP} glyph={<GLYPH.NEW_SESSION />} data-session-cleared="">
      {NEW_SESSION_WORDS}
    </NoteLine>
  );
}

const CARRY_ON_HINT = {
  SHOW: "Show what the agent was sent",
  HIDE: "Hide what the agent was sent",
} as const;

type DataMarks = { [mark: `data-${string}`]: string | undefined };

function CarryOnSummary({ line }: { line: string }): React.JSX.Element {
  const { open } = useDisclosureState();

  return (
    <Tooltip label={open ? CARRY_ON_HINT.HIDE : CARRY_ON_HINT.SHOW} fixedCopy>
      <TraceCollapsibleTrigger brightens>
        <TraceLine>
          <GlyphSlot size={ICON_SIZE.MEDIUM} ink={GLYPH_INK.INHERIT}>
            <GLYPH.CARRY_ON />
          </GlyphSlot>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <ReplayPrivate>{line}</ReplayPrivate>
          </span>
        </TraceLine>
      </TraceCollapsibleTrigger>
    </Tooltip>
  );
}

export function CarryOnLine({
  line,
  sent,
  ...marks
}: DataMarks & {
  line: string;
  sent: string;
}): React.JSX.Element {
  return (
    <Disclosure {...marks} data-carry-on="">
      <CarryOnSummary line={line} />
      <DisclosureBody inset={DISCLOSURE_BODY.NONE}>
        <p className="ui-carry-on-words">
          <ReplayPrivate>{sent}</ReplayPrivate>
        </p>
      </DisclosureBody>
    </Disclosure>
  );
}
