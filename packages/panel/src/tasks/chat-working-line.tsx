/**
 * chat-working-line.tsx -- the line a Manager's chat ends on while a turn runs: its face typing beside "Release manager is working…", a fold over the turn's work once it has done any.
 *
 * A chat holds only what was said, so a turn under way draws no row of the
 * Manager's: its chat ends on one quiet line in its messages' column
 * instead, with no name or picture of a message's, as an agent's transcript
 * ends on its working line (`managerWorkingLine`). The Manager's face leads
 * its words, typing while it works and at rest while it waits on the
 * reader's answer. Once the turn has done work, the line is a fold, the
 * transcript's own (`Disclosure`), its chevron before the face: open, it
 * draws the turn's work so far below it, still moving; it stands open only
 * for the turn it was opened in, so the next turn's work opens folded. The
 * line stands in the chat's log, which a reader hears it land in, as a
 * message is heard.
 */

import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { ManagerWorkingLine } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import {
  DISCLOSURE_BODY,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  GAP,
  GlyphSlot,
  Inline,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { type ReactNode, useState } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { WorkingLine } from "./working-time.js";

/** Whether the turn under way's work stands open above the working line, for `turnId`'s turn alone, closed until Show work opens it. */
export function useLiveWorkToggle(turnId: string | undefined): ChatWorkToggle {
  const [openFor, setOpenFor] = useState<string | undefined>(undefined);
  const shown = turnId !== undefined && openFor === turnId;

  return {
    shown,
    onToggle: () => setOpenFor(shown ? undefined : turnId),
    onShow: () => setOpenFor(turnId),
  };
}

/** The Manager's face leading the line, typing while it works, or the agent's glyph where a service older than faces names none. */
function LineFace({
  face,
  working,
}: {
  face: ManagerFaceValue | undefined;
  working: boolean;
}): ReactNode {
  return face === undefined ? (
    <GlyphSlot size={ICON_SIZE.MEDIUM}>
      <EntityGlyph kind={ENTITY_KIND.AGENT} />
    </GlyphSlot>
  ) : (
    <ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} working={working} />
  );
}

/** The face and the words the line says, as the summary of its fold or standing alone. */
function LineHead({
  line,
  face,
}: {
  line: ManagerWorkingLine;
  face: ManagerFaceValue | undefined;
}): ReactNode {
  return (
    <Inline gap={GAP.ICON} wrap={false}>
      <LineFace face={face} working={!line.waiting} />
      <WorkingLine startedAt={undefined} words={line.words} />
    </Inline>
  );
}

/**
 * The line a chat ends on while a turn runs: once the turn has done work, a
 * fold as the transcript's folds are, its chevron leading the face and the
 * words, which opens the work so far below it in the messages' column;
 * before then the face and the words alone, since there is nothing to open.
 */
export function ChatWorkingLine({
  line,
  face,
  toggle,
  work,
}: {
  line: ManagerWorkingLine;
  face: ManagerFaceValue | undefined;
  toggle: ChatWorkToggle;
  /** The turn's work so far, drawn only while the fold stands open. */
  work: () => ReactNode;
}): ReactNode {
  if (!line.work) {
    return (
      <div data-manager-working="">
        <LineHead line={line} face={face} />
      </div>
    );
  }

  return (
    <Disclosure
      open={toggle.shown}
      onOpenChange={(open) => {
        if (open !== toggle.shown) toggle.onToggle();
      }}
      data-manager-working=""
    >
      <DisclosureSummary>
        <LineHead line={line} face={face} />
      </DisclosureSummary>
      <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>{work()}</DisclosureBody>
    </Disclosure>
  );
}
