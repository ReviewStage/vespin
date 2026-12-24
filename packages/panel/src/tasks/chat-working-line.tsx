import { ENTITY_KIND } from "@repo/features/entity-kind";
import { chatWorkWords, type ManagerWorkingLine } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import {
  DISCLOSURE_BODY,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  GlyphSlot,
  NOTE_LINE_LOOK,
  NoteLine,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { type ReactNode, useState } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { WorkingLine } from "./working-time.js";

export function useLiveWorkToggle(turnId: string | undefined): ChatWorkToggle {
  const [openFor, setOpenFor] = useState<string | undefined>(undefined);
  const shown = turnId !== undefined && openFor === turnId;

  return {
    shown,
    onToggle: () => setOpenFor(shown ? undefined : turnId),
    onShow: () => setOpenFor(turnId),
  };
}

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

export function ChatWorkingLine({
  line,
  paused,
  face,
  toggle,
  work,
}: {
  line: ManagerWorkingLine;
  paused: boolean;
  face: ManagerFaceValue | undefined;
  toggle: ChatWorkToggle;
  work: () => ReactNode;
}): ReactNode {
  const words = paused ? (
    <NoteLine look={NOTE_LINE_LOOK.INSET}>{chatWorkWords(toggle.shown)}</NoteLine>
  ) : (
    <WorkingLine
      startedAt={undefined}
      words={line.words}
      waiting={line.waiting}
      marked={face === undefined}
    />
  );

  return (
    <div
      className="manager-turn-under-way"
      data-manager-working=""
      data-folds={line.work ? "" : undefined}
    >
      <span className="manager-turn-face">
        <LineFace face={face} working={!line.waiting && !paused} />
      </span>
      <div className="manager-turn-line">
        {line.work ? (
          <Disclosure
            open={toggle.shown}
            onOpenChange={(open) => {
              if (open !== toggle.shown) toggle.onToggle();
            }}
          >
            <DisclosureSummary>{words}</DisclosureSummary>
            <DisclosureBody inset={DISCLOSURE_BODY.NONE}>{work()}</DisclosureBody>
          </Disclosure>
        ) : (
          words
        )}
      </div>
    </div>
  );
}
