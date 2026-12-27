import { TIME_LOOK } from "@repo/features/time-look";
import { QuietWords, TranscriptRail, type TranscriptRailMark } from "@repo/ui";
import { land } from "@repo/ui/landed";
import type { VirtualRowsHandle } from "@repo/ui/virtual-rows";
import {
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { type Actor, actorName } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark, BotBadge } from "../actor-ref.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { usePhoneRoom } from "../stage-room.js";
import { Time } from "../time.js";
import { useAgentTabBox } from "./agent-tab-frame.js";
import { drawnMessages, messageElement } from "./message-links.js";
import type { SentLine } from "./sent-lines.js";

const READER_NAME = "You";

export interface RailLine {
  readonly rowKey: string;
  readonly line: SentLine;
}

function sameKeys(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((key, at) => key === other[at]);
}

function standsIn(element: HTMLElement, view: DOMRect): boolean {
  const box = element.getBoundingClientRect();

  return box.bottom > view.top && box.top < view.bottom;
}

function linesInView(
  box: HTMLElement,
  rows: VirtualRowsHandle,
  lines: readonly RailLine[],
): readonly string[] {
  const view = box.getBoundingClientRect();
  const drawn = drawnMessages(box);
  const drawnRows = new Set(rows.drawnKeys());

  return lines.flatMap(({ rowKey, line }) => {
    const element =
      drawn.get(line.messageId) ?? (drawnRows.has(rowKey) ? rows.rowElement(rowKey) : undefined);

    return element !== undefined && standsIn(element, view) ? [line.messageId] : [];
  });
}

function useLinesInView(
  list: RefObject<HTMLDivElement | null>,
  rows: RefObject<VirtualRowsHandle | null>,
  lines: readonly RailLine[],
): ReadonlySet<string> {
  const [inView, setInView] = useState<readonly string[]>([]);
  const latest = useRef(lines);
  const placed = useRef(false);
  useLayoutEffect(() => {
    latest.current = lines;
  }, [lines]);

  const read = useCallback(() => {
    const box = list.current;
    const handle = rows.current;

    if (box === null || handle === null) return;
    const next = linesInView(box, handle, latest.current);

    if (next.length > 0) placed.current = true;
    setInView((was) => (sameKeys(was, next) ? was : next));
  }, [list, rows]);

  useEffect(() => {
    const box = list.current;

    if (box === null) return;
    let frame = 0;

    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };

    box.addEventListener("scroll", soon, { passive: true });

    const sized = new ResizeObserver(() => {
      if (placed.current) soon();
      else flushSync(read);
    });

    sized.observe(box);

    for (const held of box.children) sized.observe(held);

    return () => {
      box.removeEventListener("scroll", soon);
      sized.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [list, read]);
  useEffect(read, [lines, read]);

  return useMemo(() => new Set(inView), [inView]);
}

function centerIn(box: HTMLElement, rows: VirtualRowsHandle, element: HTMLElement): void {
  const view = box.getBoundingClientRect();
  const at = element.getBoundingClientRect();
  rows.scrollBy(at.top + at.height / 2 - (view.top + view.height / 2));
}

function SheetTag({
  sender,
  sentAt,
}: {
  sender: Actor | undefined;
  sentAt: number | undefined;
}): React.JSX.Element {
  return (
    <>
      {sender === undefined ? null : <BotBadge actor={sender} />}
      {sentAt === undefined ? null : (
        <QuietWords>
          <Time at={sentAt} look={TIME_LOOK.SINCE} hint={false} />
        </QuietWords>
      )}
    </>
  );
}

export const AgentRail = memo(function AgentRail({
  lines,
  list,
  rows,
  bringIn,
}: {
  lines: readonly RailLine[];
  list: RefObject<HTMLDivElement | null>;
  rows: RefObject<VirtualRowsHandle | null>;
  bringIn: (messageId: string, then: (row: HTMLElement) => void) => boolean;
}): React.JSX.Element | null {
  const { readerId } = useMemberDirectory();
  const reader = usePerson(readerId === undefined ? undefined : { userId: readerId, name: "" });
  const inView = useLinesInView(list, rows, lines);
  const narrow = usePhoneRoom();
  const tab = useAgentTabBox();

  const marks = lines.map(
    ({ line }): TranscriptRailMark => ({
      key: line.messageId,
      sender: line.sender === undefined ? READER_NAME : actorName(line.sender),
      words: line.words,
      face: <ActorMark actor={line.sender ?? reader} size={ACTOR_SIZE.INLINE} />,
      tag: <SheetTag sender={line.sender} sentAt={line.sentAt} />,
      shown: inView.has(line.messageId),
    }),
  );

  const onJump = (messageId: string) => {
    bringIn(messageId, (row) => {
      const element = messageElement(row, messageId);
      requestAnimationFrame(() => {
        const box = list.current;
        const handle = rows.current;

        if (element !== undefined && box !== null && handle !== null) {
          centerIn(box, handle, element);
        }

        land(element ?? row);
      });
    });
  };

  const rail = <TranscriptRail marks={marks} narrow={narrow} onJump={onJump} />;

  return tab === null ? rail : createPortal(rail, tab);
});
