import { QUEUE_WORDS } from "@repo/features/agent-queue-words";
import { AskFirstIcon, CHIP_LOOK, Chip, ChipName } from "@repo/ui";
import { GLYPH, InboxIcon } from "@repo/ui/icons";
import { type ReactNode, useId, useState } from "react";
import { WaitingCount } from "../desktop/task-row-parts.js";
import type { DockedPullRequest } from "./agent-model.js";
import { PublishedChip, type PublishedDoors } from "./agent-published.js";
import { type AgentThreads, threadsLine } from "./threads-dock.js";
import { useRoomTaken } from "./use-room-taken.js";

const DOCK_WORDS = {
  LABEL: "Agent activity",
  approvals: (count: number) => (count === 1 ? "Approval" : "Approvals"),
  queued: (count: number) => `${count} queued`,
} as const;

export interface PhoneDockQueue {
  readonly count: number;
  readonly editing: boolean;
  readonly rows: ReactNode;
}

export interface PhoneDockPullRequests {
  readonly docked: readonly DockedPullRequest[];
  readonly doors: PublishedDoors;
}

function ChipRow({
  onRoom,
  children,
}: {
  onRoom: (room: number) => void;
  children: ReactNode;
}): ReactNode {
  const row = useRoomTaken<HTMLUListElement>(onRoom);

  return (
    <ul
      ref={row}
      className="phone-dock m-0 flex list-none gap-ui-8 overflow-x-auto overscroll-x-contain pt-0 pb-row-inset [scrollbar-width:none] [&_.ui-chip-face>svg]:text-muted-foreground"
      aria-label={DOCK_WORDS.LABEL}
    >
      {children}
    </ul>
  );
}

export function PhoneDock({
  approvals,
  threads,
  pullRequests,
  queue,
  onRoom,
}: {
  approvals: { readonly waiting: number; readonly onShow: () => void } | undefined;
  threads: AgentThreads | undefined;
  pullRequests?: PhoneDockPullRequests | undefined;
  queue?: PhoneDockQueue | undefined;
  onRoom: (room: number) => void;
}): ReactNode {
  const [queueOpened, setQueueOpened] = useState(false);
  const rows = useId();
  const asking = approvals !== undefined && approvals.waiting > 0;
  const inbox = threads === undefined ? undefined : threadsLine(threads);
  const docked = pullRequests?.docked ?? [];
  const queues = queue !== undefined && queue.count > 0;
  const queueOpen = queues && (queueOpened || queue.editing);

  if (queueOpened && !queues) setQueueOpened(false);

  if (!asking && inbox === undefined && docked.length === 0 && !queues) return null;

  return (
    <>
      <ChipRow onRoom={onRoom}>
        {asking ? (
          <li className="flex flex-none">
            <Chip look={CHIP_LOOK.PILL} onClick={approvals.onShow}>
              <AskFirstIcon aria-hidden="true" />
              <ChipName>{DOCK_WORDS.approvals(approvals.waiting)}</ChipName>
              <WaitingCount count={approvals.waiting} />
            </Chip>
          </li>
        ) : null}
        {inbox === undefined ? null : (
          <li className="flex flex-none">
            <Chip look={CHIP_LOOK.PILL} onClick={() => threads?.onOpen(inbox.opens)}>
              <InboxIcon aria-hidden="true" />
              <ChipName>{inbox.words}</ChipName>
              <WaitingCount count={inbox.waiting} />
            </Chip>
          </li>
        )}
        {pullRequests === undefined
          ? null
          : docked.map(({ pullRequest }) => (
              <li key={pullRequest.url} className="flex flex-none">
                <PublishedChip pullRequest={pullRequest} doors={pullRequests.doors} />
              </li>
            ))}
        {queues ? (
          <li className="flex flex-none">
            <Chip
              look={CHIP_LOOK.PILL}
              aria-expanded={queueOpen}
              aria-controls={rows}
              aria-label={`${QUEUE_WORDS.LIST}, ${queue.count}`}
              onClick={() => setQueueOpened(!queueOpen)}
            >
              <GLYPH.QUEUED aria-hidden="true" />
              <ChipName>{DOCK_WORDS.queued(queue.count)}</ChipName>
            </Chip>
          </li>
        ) : null}
      </ChipRow>
      {queueOpen ? <div id={rows}>{queue.rows}</div> : null}
    </>
  );
}
