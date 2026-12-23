import { REMIND_TIMES, remindWords } from "@repo/features/inbox-remind-times";
import { LATER_SECTION_LABEL } from "@repo/features/later-list-words";
import { isDue, LATER_FILTER } from "@repo/features/later-model";
import {
  LATER_SUBJECT,
  type LaterRow as LaterRowValue,
  type LaterSubjectKind,
} from "@repo/features/later-wire";
import { LATER_WORDS } from "@repo/features/later-words";
import { type ReactNode, useCallback, useRef } from "react";
import { GLYPH } from "../../icons/icons.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { LIST_ROW_META, LIST_ROW_TITLE_LINES, ListRow } from "../list-row/list-row.js";
import type { MenuAction, MenuEntry } from "../menu/menu.js";
import { LATER_MARK, LaterMarkShown, ReminderDue } from "../message/reminder-mark.js";
import { Skeleton } from "../skeleton/skeleton.js";
import { TIME_LOOK, Time } from "../time/time.js";

export const LATER_ROW_WORDS = {
  THING: "Later item",
  OPEN: "Open",
} as const;

const PLACE_PART = " · ";

export type LaterKnownSubject = Extract<LaterRowValue["subject"], { kind: LaterSubjectKind }>;

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterKnownSubject, { kind: Kind }>;

export type LaterKnownRow = Omit<LaterRowValue, "subject"> & {
  readonly subject: LaterKnownSubject;
};

export interface LaterRowDoors {
  readonly onRemind: (at: number | null) => void;
  readonly onPick: (anchor: Element) => void;
  readonly onRemove: () => void;
  readonly onOpen: () => void;
}

interface SubjectBody {
  readonly title: string;
  readonly description: string;
}

const LATER_SUBJECT_BODY = {
  [LATER_SUBJECT.MESSAGE]: (subject: SubjectOf<typeof LATER_SUBJECT.MESSAGE>) => {
    const { title, authorName, preview } = subject;
    const place = title ?? authorName ?? LATER_ROW_WORDS.THING;

    const said =
      authorName === null || authorName === place
        ? preview
        : preview === ""
          ? authorName
          : `${authorName}: ${preview}`;

    return { title: place, description: said };
  },
} as const satisfies {
  readonly [Kind in LaterSubjectKind]: (subject: SubjectOf<Kind>) => SubjectBody;
};

function remindTimeActions(onAt: (at: number) => void): MenuAction[] {
  const now = Date.now();

  return REMIND_TIMES.map((time) => ({
    label: time.label,
    detail: remindWords(time.at(now), now),
    onSelect: () => onAt(time.at(Date.now())),
  }));
}

function LaterWhen({ row, now }: { row: LaterKnownRow; now: number }): ReactNode {
  const { remindAt, completedAt, savedAt } = row;

  if (remindAt === null) return <LaterMarkShown mark={{ standing: LATER_MARK.SET_ASIDE }} />;

  if (!isDue({ savedAt, remindAt, completedAt }, now))
    return <ReminderDue at={remindAt} now={now} />;

  return (
    <span className="ui-later-when inline-flex items-center gap-icon-gap-compact text-caption font-ui-semibold text-attention [&_svg]:size-caption-glyph">
      <GLYPH.TIME aria-hidden="true" />
      <ReplayUnmask>{LATER_SECTION_LABEL[LATER_FILTER.OVERDUE]}</ReplayUnmask>
      <Time
        at={remindAt}
        look={TIME_LOOK.DUE}
        now={now}
        hint={false}
        className="font-ui-regular text-muted-foreground"
      />
    </span>
  );
}

function laterGroups(doors: LaterRowDoors, anchor: () => Element | null): MenuEntry[][] {
  const setAside: MenuAction = {
    label: LATER_WORDS.SET_ASIDE,
    onSelect: () => doors.onRemind(null),
  };

  const pick: MenuAction = {
    label: LATER_WORDS.PICK,
    icon: <GLYPH.TIME />,
    onSelect: () => {
      const at = anchor();

      if (at !== null) doors.onPick(at);
    },
  };

  const later: MenuEntry = {
    label: LATER_WORDS.LATER,
    icon: <GLYPH.TIME />,
    items: [setAside, ...remindTimeActions(doors.onRemind), pick],
  };

  return [
    [later],
    [
      { label: LATER_ROW_WORDS.OPEN, icon: <GLYPH.SHOW />, onSelect: doors.onOpen },
      { label: LATER_WORDS.REMOVE, icon: <GLYPH.INBOX />, onSelect: doors.onRemove },
    ],
  ];
}

export function LaterRow({
  row,
  now,
  doors,
}: {
  row: LaterKnownRow;
  now: number;
  doors: LaterRowDoors;
}): React.JSX.Element {
  const element = useRef<HTMLElement | null>(null);
  const body = LATER_SUBJECT_BODY[row.subject.kind](row.subject);

  const placed = useCallback((held: HTMLElement | null) => {
    element.current = held;
  }, []);

  return (
    <ListRow
      ref={placed}
      title={body.title}
      titleReplayMasked
      description={body.description}
      descriptionReplayMasked
      titleLines={LIST_ROW_TITLE_LINES.ONE}
      meta={<LaterWhen row={row} now={now} />}
      metaAt={LIST_ROW_META.TITLE}
      describedAs={`${body.title}${PLACE_PART}${body.description}`}
      onPress={doors.onOpen}
      menu={{
        thing: LATER_ROW_WORDS.THING,
        groups: laterGroups(doors, () => element.current),
        replayUnmasked: true,
      }}
    />
  );
}

export function LaterRowSkeleton({
  widths,
}: {
  widths: { readonly title: string; readonly line: string };
}): React.JSX.Element {
  return (
    <ListRow
      title={<Skeleton width={widths.title} />}
      description={<Skeleton width={widths.line} />}
      metaAt={LIST_ROW_META.TITLE}
    />
  );
}
