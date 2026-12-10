import {
  LATER_LIST_WORDS,
  LATER_SECTION_LABEL,
  LATER_SECTIONS,
  LATER_SECTIONS_OPEN_AT_FIRST,
  type LaterSection,
} from "@repo/features/later-list-words";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_FILTER, laterList, laterMessagePlace } from "@repo/features/later-model";
import { LATER_SUBJECT, type LaterSubjectKind } from "@repo/features/later-wire";
import type { LinkDestination } from "@repo/features/link-grammar";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  GROUP_LOOK,
  GroupHeader,
  GroupSectionBody,
  type LaterKnownRow,
  type LaterKnownSubject,
  LaterRow,
  LaterRowSkeleton,
  List,
  ScrollArea,
  SkeletonRegion,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import {
  type InboxThreadStripTab,
  inboxThreadTab,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { readFailedShown } from "../failure-report.js";
import { laterRetryMutation } from "../live-reads.js";
import { useLaterPicker } from "./inbox-remind.js";
import { type LaterDoors, laterTimed, useLaterHeld, useLaterWrites } from "./message-later.js";

const LATER_SKELETON_ROWS = [
  { title: "36%", line: "82%" },
  { title: "30%", line: "68%" },
  { title: "40%", line: "88%" },
] as const;

const KNOWN_KINDS: ReadonlySet<string> = new Set<LaterSubjectKind>(Object.values(LATER_SUBJECT));

const NO_ROWS: readonly LaterLiveRow[] = [];

export type LaterOpen = (row: LaterKnownRow) => void;

export interface LaterOpenDoors {
  readonly listed: (itemId: string) => boolean;
  readonly onThread: (tab: ThreadStripTab | InboxThreadStripTab) => void;
  readonly onAgent: (agentId: string) => void;
  readonly onPlace: ((place: LinkDestination) => void) | undefined;
}

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterKnownSubject, { kind: Kind }>;

const LATER_OPEN = {
  [LATER_SUBJECT.MESSAGE]: (
    subject: SubjectOf<typeof LATER_SUBJECT.MESSAGE>,
    doors: LaterOpenDoors,
  ) => {
    const { itemId, agentId, threadRoot } = subject;
    const place = laterMessagePlace(subject);
    const inboxHere = itemId !== null && (doors.listed(itemId) || doors.onPlace === undefined);

    if (agentId === null) return;

    if (inboxHere) doors.onThread(inboxThreadTab(itemId, agentId));
    else if (itemId === null && threadRoot !== null) doors.onThread(threadTab(threadRoot, agentId));
    else if (place !== undefined && doors.onPlace !== undefined) doors.onPlace(place);
    else doors.onAgent(agentId);
  },
} as const satisfies {
  readonly [Kind in LaterSubjectKind]: (subject: SubjectOf<Kind>, doors: LaterOpenDoors) => void;
};

function known(row: LaterLiveRow): row is LaterLiveRow & LaterKnownRow {
  return KNOWN_KINDS.has(row.subject.kind);
}

function useKnownLater() {
  const held = useLaterHeld();
  const rows = heldValue(held) ?? NO_ROWS;
  const listed = useMemo(() => rows.filter(known), [rows]);

  return {
    standing: held.standing,
    cause: held.standing === HELD_STANDING.NEVER_FAILED ? held.cause : undefined,
    listed,
  };
}

function LaterListSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={LATER_LIST_WORDS.READING}>
      <List label={LATER_LIST_WORDS.TITLE}>
        {LATER_SKELETON_ROWS.map((widths) => (
          <LaterRowSkeleton key={widths.line} widths={widths} />
        ))}
      </List>
    </SkeletonRegion>
  );
}

function LaterEmpty({ children }: { children: string }): React.JSX.Element {
  return (
    <ReplayUnmask>
      <EmptyState replayUnmasked icon={<GLYPH.TIME />}>
        {children}
      </EmptyState>
    </ReplayUnmask>
  );
}

function LaterSectionRows({
  section,
  rows,
  open,
  onOpenChange,
  now,
  writes,
  picker,
  onOpen,
}: {
  section: LaterSection;
  open: boolean;
  onOpenChange: (section: LaterSection, open: boolean) => void;
  rows: readonly LaterKnownRow[];
  now: number;
  writes: LaterDoors;
  picker: ReturnType<typeof useLaterPicker>;
  onOpen: LaterOpen;
}): React.JSX.Element {
  const label = LATER_SECTION_LABEL[section];

  return (
    <ReplayUnmask>
      <GroupHeader
        look={GROUP_LOOK.SECTION}
        label={label}
        count={{ value: rows.length }}
        fold={{ open, onOpenChange: (opened: boolean) => onOpenChange(section, opened) }}
      >
        <ReplayMask>
          <GroupSectionBody>
            <List label={label}>
              {rows.map((row) => (
                <LaterRow
                  key={row.id}
                  row={row}
                  now={now}
                  doors={{
                    onRemind: (at) => writes.change(laterTimed(row, at)),
                    onPick: (anchor) =>
                      picker.pick(
                        anchor,
                        (at) => writes.change(laterTimed(row, at)),
                        row.remindAt ?? undefined,
                      ),
                    onRemove: () => writes.remove(row.id),
                    onOpen: () => onOpen(row),
                  }}
                />
              ))}
            </List>
          </GroupSectionBody>
        </ReplayMask>
      </GroupHeader>
    </ReplayUnmask>
  );
}

export function laterOpener(doors: LaterOpenDoors): LaterOpen {
  return (row) => LATER_OPEN[row.subject.kind](row.subject, doors);
}

export function useLaterOverdue(): number {
  const { listed } = useKnownLater();
  const now = useMinute();

  return useMemo(
    () => laterList(listed, LATER_FILTER.OVERDUE, now).counts[LATER_FILTER.OVERDUE],
    [listed, now],
  );
}

export function LaterList({ onOpen }: { onOpen: LaterOpen }): React.JSX.Element {
  const { standing, cause, listed } = useKnownLater();
  const now = useMinute();
  const writes = useLaterWrites();
  const { mutate: retry } = useMutation(laterRetryMutation());
  const room = useRef<HTMLElement | null>(null);
  const picker = useLaterPicker(room);
  const [sectionsOpen, setSectionsOpen] = useState(LATER_SECTIONS_OPEN_AT_FIRST);

  const openSection = useCallback(
    (section: LaterSection, open: boolean) =>
      setSectionsOpen((held) => ({ ...held, [section]: open })),
    [],
  );

  const sections = useMemo(
    () =>
      LATER_SECTIONS.map((section) => ({
        section,
        rows: laterList(listed, section, now).items,
      })).filter(({ rows }) => rows.length > 0),
    [listed, now],
  );

  const body =
    standing === HELD_STANDING.NEVER ? (
      <LaterListSkeleton />
    ) : standing === HELD_STANDING.NEVER_FAILED ? (
      <ErrorState
        failure={readFailedShown(FAILURE_SURFACE.LATER_READ, cause)}
        onRetry={() => retry(undefined)}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
      >
        <ReplayUnmask>{LATER_LIST_WORDS.NOT_READ}</ReplayUnmask>
      </ErrorState>
    ) : sections.length === 0 ? (
      <LaterEmpty>{LATER_LIST_WORDS.EMPTY}</LaterEmpty>
    ) : (
      <div className="later-list-sections flex flex-col gap-section-gap">
        {sections.map(({ section, rows }) => (
          <LaterSectionRows
            key={section}
            section={section}
            rows={rows}
            open={sectionsOpen[section]}
            onOpenChange={openSection}
            now={now}
            writes={writes}
            picker={picker}
            onOpen={onOpen}
          />
        ))}
      </div>
    );

  return (
    <Fill as={FILL_ELEMENT.SECTION} ref={room} aria-label={LATER_LIST_WORDS.TITLE}>
      <ScrollArea>
        <div className="later-list-column mx-auto w-full max-w-page-measure px-list-inset pt-section-gap pb-list-inset">
          {body}
        </div>
      </ScrollArea>
      {picker.popover}
    </Fill>
  );
}
