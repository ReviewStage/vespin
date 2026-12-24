import { compactedWords, movedWords, NEW_SESSION_WORDS } from "@repo/features/agent-notice-words";
import type { CompactedNotice } from "@repo/wire/ui-messages";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { GLYPH } from "../../icons/icons.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import {
  DISCLOSURE_BODY,
  Disclosure,
  DisclosureBody,
  useDisclosureState,
} from "../disclosure/disclosure.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { LineSummary } from "../line-button/line-button.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { Tooltip } from "../tooltip/hint.js";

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
      <LineSummary brightens>
        <GlyphSlot size={ICON_SIZE.MEDIUM} ink={GLYPH_INK.INHERIT}>
          <GLYPH.CARRY_ON />
        </GlyphSlot>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <ReplayPrivate>{line}</ReplayPrivate>
        </span>
      </LineSummary>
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
