import { LATER_SUBJECT } from "@repo/features/later-wire";
import { type LaterKnownRow, LaterRow, type LaterRowDoors, LaterRowSkeleton, List } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const HOUR = 3_600_000;

const NOW = Date.UTC(2026, 11, 8, 15, 0);

const DOORS: LaterRowDoors = {
  onRemind: () => undefined,
  onPick: () => undefined,
  onRemove: () => undefined,
  onOpen: () => undefined,
};

function message(id: string, authorName: string, title: string, preview: string) {
  return {
    kind: LATER_SUBJECT.MESSAGE,
    messageId: id,
    agentId: "agent",
    chatId: id,
    threadRoot: null,
    itemId: null,
    taskId: null,
    title,
    authorUserId: null,
    authorName,
    preview,
    sentAt: NOW - 5 * HOUR,
  } as const;
}

const ROWS: readonly LaterKnownRow[] = [
  {
    id: "overdue",
    subject: message(
      "m1",
      "Release agent",
      "Ship the 2.4 release",
      "The notarized build is ready to tag.",
    ),
    savedAt: NOW - 4 * HOUR,
    remindAt: NOW - HOUR,
    completedAt: null,
  },
  {
    id: "upcoming",
    subject: message(
      "m2",
      "Review agent",
      "Fix the refresh",
      "Two comments are left on the retry path.",
    ),
    savedAt: NOW - 3 * HOUR,
    remindAt: NOW + 3 * HOUR,
    completedAt: null,
  },
  {
    id: "set-aside",
    subject: message(
      "m3",
      "Docs agent",
      "Docs agent",
      "The migration guide now covers the new flags.",
    ),
    savedAt: NOW - 2 * HOUR,
    remindAt: null,
    completedAt: null,
  },
];

const SKELETON_ROWS = [
  { title: "36%", line: "82%" },
  { title: "30%", line: "68%" },
] as const;

function LaterRows(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="later-rows" title="Overdue, upcoming, and set aside">
        <List label="Later">
          {ROWS.map((row) => (
            <LaterRow key={row.id} row={row} now={NOW} doors={DOORS} />
          ))}
        </List>
      </CatalogSection>
      <CatalogSection id="later-rows-skeleton" title="Loading">
        <List label="Later">
          {SKELETON_ROWS.map((widths) => (
            <LaterRowSkeleton key={widths.line} widths={widths} />
          ))}
        </List>
      </CatalogSection>
    </>
  );
}

export const LATER_ROWS_EXAMPLE: Example = {
  id: "later-rows",
  title: "Later rows",
  Render: LaterRows,
};
