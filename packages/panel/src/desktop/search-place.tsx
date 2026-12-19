import { dateToday, readerZone } from "@repo/features/date-mention";
import { dayOf, lastDays } from "@repo/features/day-range";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MESSAGE_SEARCH_KIND } from "@repo/features/message-search-live";
import {
  MESSAGE_HIT_WORDS,
  type MessageHitOpening,
  type MessageHitPlace,
  messageHitMarks,
  messageHitPlaceHeading,
  messageHitPlaces,
  messageHitWho,
  openedMessageHits,
} from "@repo/features/message-search-model";
import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  MESSAGE_SEARCH_SORT,
  type MessageSearchFrom,
  type MessageSearchIn,
  type MessageSearchSort,
  messageSearchAsked,
} from "@repo/features/message-search-query";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { taskKey } from "@repo/features/workspace-key";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  CHIP_POPOVER_LOOK,
  CHOICE_BAR_LOOK,
  ChipPopover,
  ChoiceBar,
  COLLECTION_FILTERS_LOOK,
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  ContextLines,
  commandKeyshortcuts,
  DateRangeChip,
  type DateRangePreset,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  LIST_INSET,
  List,
  ListGroupHead,
  ListRow,
  type MenuRow,
  PAGE_FRAME,
  SearchField,
  Shortcut,
  SKELETON_KIND,
  Skeleton,
  Time,
  Toolbar,
  useMinute,
  usePageScroll,
} from "@repo/ui";
import { memberActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate, ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { VirtualRowMeasurements, VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useSelector } from "@tanstack/react-store";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import {
  MessageHitAuthorIcon,
  MessageHitIcon,
  MessageHitTaskGlyph,
  MessageSearchAgentGlyph,
} from "../entities/message-hit-icon.js";
import { unreadShown } from "../failure-report.js";
import { useInboxOn } from "../inbox-on.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { useRoutedMemory } from "../places/routed-exits.js";
import { focusSearchField, Highlighted } from "../search-field.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useOpenMessageHit } from "../tasks/message-hit-open.js";
import { keptForSort, keptForTyping } from "../tasks/message-search-kept.js";
import {
  MESSAGE_SEARCH_ROW,
  MESSAGE_SEARCH_VIEW_WORDS,
  type MessageSearchChips,
  type MessageSearchRow,
  messageSearchChips,
  messageSearchFromPick,
  messageSearchFromWords,
  messageSearchInPick,
  messageSearchInWords,
  messageSearchRows,
  messageSearchWhenRange,
  messageSearchWhenWords,
  withMessageSearchFrom,
  withMessageSearchIn,
  withMessageSearchWhen,
} from "../tasks/message-search-view-model.js";
import { useMessageSearch } from "../tasks/use-message-search.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useManagerChoices } from "../tasks/workspace-managers.js";
import { useShellPlaces } from "./desktop-shell.js";
import { PhoneHead } from "./phone-head.js";

const WORDS = MESSAGE_SEARCH_VIEW_WORDS;

const NOTHING = (): void => undefined;

const ROW_ESTIMATE_PX = 64;

const CLEARED = "cleared";

const WHEN_PRESET = {
  CLEARED: "any",
  WEEK: "week",
  MONTH: "month",
  YEAR: "year",
} as const;

type WhenPreset = (typeof WHEN_PRESET)[keyof typeof WHEN_PRESET];

const WHEN_DAYS = {
  [WHEN_PRESET.WEEK]: { days: 7, label: "Last 7 days" },
  [WHEN_PRESET.MONTH]: { days: 30, label: "Last 30 days" },
  [WHEN_PRESET.YEAR]: { days: 365, label: "Last 12 months" },
} as const;

const SORT_ITEMS = [
  { value: MESSAGE_SEARCH_SORT.BEST, label: WORDS.BEST },
  { value: MESSAGE_SEARCH_SORT.NEWEST, label: WORDS.NEWEST },
] as const;

const SKELETON_ROWS = [
  { who: "7rem", lines: ["82%", "46%"] },
  { who: "5.5rem", lines: ["74%"] },
  { who: "8rem", lines: ["88%", "52%"] },
] as const;

function todayNow(now: number): string {
  return dateToday(now, readerZone()) ?? dayOf(new Date(now));
}

function whenPresets(today: string): readonly DateRangePreset<WhenPreset>[] {
  return Object.entries(WHEN_DAYS).flatMap(([value, preset]) => {
    const named = Object.values(WHEN_PRESET).find((each) => each === value);

    return named === undefined
      ? []
      : [{ value: named, label: preset.label, range: lastDays(today, preset.days) }];
  });
}

interface Picks<Filter> {
  readonly rows: readonly MenuRow[];
  readonly filters: ReadonlyMap<string, Filter>;
}

function picksOf<Filter>(
  cleared: string,
  sections: readonly {
    readonly heading: string | undefined;
    readonly named: boolean;
    readonly choices: readonly {
      readonly filter: Filter;
      readonly label: string;
      readonly icon: React.ReactNode;
    }[];
  }[],
  pick: (filter: Filter) => string,
): Picks<Filter> {
  const filters = new Map<string, Filter>();
  const rows: MenuRow[] = [{ id: CLEARED, label: cleared }];

  for (const section of sections) {
    for (const choice of section.choices) {
      const id = pick(choice.filter);

      if (filters.has(id)) continue;
      filters.set(id, choice.filter);
      rows.push({
        id,
        label: choice.label,
        icon: choice.icon,
        terms: [choice.label],
        section: section.heading,
        replayMasked: section.named,
      });
    }
  }

  return { rows, filters };
}

function chipValue(
  filters: readonly unknown[],
  pick: string | undefined,
  known: ReadonlyMap<string, unknown>,
): string | undefined {
  if (filters.length === 0) return CLEARED;

  return pick !== undefined && known.has(pick) ? pick : undefined;
}

function FromChip({
  typed,
  chips,
  tasks,
  onTyped,
}: {
  typed: string;
  chips: MessageSearchChips;
  tasks: TasksControl;
  onTyped: (typed: string) => void;
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const managers = useManagerChoices(tasks.signedIn ? tasks.workspace?.id : undefined);

  const picks = picksOf<MessageSearchFrom>(
    WORDS.ANYONE,
    [
      {
        heading: undefined,
        named: false,
        choices: [
          {
            filter: { kind: MESSAGE_SEARCH_FROM.AGENTS },
            label: WORDS.ANY_AGENT,
            icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
          },
        ],
      },
      {
        heading: WORDS.PEOPLE,
        named: true,
        choices: (directory.members ?? []).map((member) => ({
          filter: { kind: MESSAGE_SEARCH_FROM.MEMBER, name: member.name },
          label: member.name,
          icon: (
            <ActorMark actor={memberActor(member, directory.readerId)} size={ACTOR_SIZE.INLINE} />
          ),
        })),
      },
      {
        heading: WORDS.MANAGERS,
        named: true,
        choices: managers.flatMap((manager) =>
          manager.title === null
            ? []
            : [
                {
                  filter: { kind: MESSAGE_SEARCH_FROM.AGENT, name: manager.title },
                  label: manager.title,
                  icon: (
                    <MessageSearchAgentGlyph
                      agentId={manager.id}
                      model={manager.model}
                      face={manager.face}
                    />
                  ),
                },
              ],
        ),
      },
    ],
    messageSearchFromPick,
  );

  const lit = chips.from.length > 0;

  return (
    <ChipPopover
      label={WORDS.FROM}
      look={CHIP_POPOVER_LOOK.FILTER}
      lit={lit}
      glyph={<GLYPH.PERSON />}
      words={messageSearchFromWords(chips)}
      menu={{
        rows: picks.rows,
        value: chipValue(chips.from, chips.fromPick, picks.filters),
        placeholder: WORDS.FROM,
        noMatch: WORDS.NO_MATCH,
        onPick: (id) => onTyped(withMessageSearchFrom(typed, picks.filters.get(id))),
      }}
    />
  );
}

function taskPlaces(
  places: readonly MessageHitPlace[],
  workspaceName: string | undefined,
): readonly {
  readonly filter: MessageSearchIn;
  readonly label: string;
  readonly icon: React.ReactNode;
}[] {
  if (workspaceName === undefined) return [];

  return places.flatMap((place) => {
    const hit = place.hits[0]?.hit;

    if (hit === undefined || hit.taskNumber === null || hit.taskId === null) return [];
    const key = taskKey(workspaceName, hit.taskNumber);

    return [
      {
        filter: { kind: MESSAGE_SEARCH_IN.TASK, key },
        label: hit.kind === MESSAGE_SEARCH_KIND.TASK ? `${key} ${hit.placeName}` : key,
        icon: <MessageHitTaskGlyph taskId={hit.taskId} status={hit.taskStatus ?? undefined} />,
      },
    ];
  });
}

function InChip({
  typed,
  chips,
  tasks,
  places,
  onTyped,
}: {
  typed: string;
  chips: MessageSearchChips;
  tasks: TasksControl;
  places: readonly MessageHitPlace[];
  onTyped: (typed: string) => void;
}): React.JSX.Element {
  const inboxOn = useInboxOn();
  const managers = useManagerChoices(tasks.signedIn ? tasks.workspace?.id : undefined);

  const picks = picksOf<MessageSearchIn>(
    WORDS.ANYWHERE,
    [
      {
        heading: undefined,
        named: false,
        choices: inboxOn
          ? [
              {
                filter: { kind: MESSAGE_SEARCH_IN.INBOX },
                label: WORDS.INBOX,
                icon: <EntityGlyph kind={ENTITY_KIND.INBOX} />,
              },
            ]
          : [],
      },
      {
        heading: WORDS.MANAGERS,
        named: true,
        choices: managers.flatMap((manager) =>
          manager.title === null
            ? []
            : [
                {
                  filter: { kind: MESSAGE_SEARCH_IN.MANAGER, name: manager.title },
                  label: manager.title,
                  icon: (
                    <MessageSearchAgentGlyph
                      agentId={manager.id}
                      model={manager.model}
                      face={manager.face}
                    />
                  ),
                },
              ],
        ),
      },
      { heading: WORDS.TASKS, named: true, choices: taskPlaces(places, tasks.workspace?.name) },
    ],
    messageSearchInPick,
  );

  return (
    <ChipPopover
      label={WORDS.IN}
      look={CHIP_POPOVER_LOOK.FILTER}
      lit={chips.in.length > 0}
      glyph={<GLYPH.SECTION />}
      words={messageSearchInWords(chips)}
      menu={{
        rows: picks.rows,
        value: chipValue(chips.in, chips.inPick, picks.filters),
        placeholder: WORDS.IN,
        noMatch: WORDS.NO_MATCH,
        onPick: (id) => onTyped(withMessageSearchIn(typed, picks.filters.get(id))),
      }}
    />
  );
}

function WhenChip({
  typed,
  chips,
  onTyped,
}: {
  typed: string;
  chips: MessageSearchChips;
  onTyped: (typed: string) => void;
}): React.JSX.Element {
  const today = todayNow(useMinute());

  return (
    <DateRangeChip<WhenPreset>
      label={WORDS.WHEN}
      words={messageSearchWhenWords(chips)}
      glyph={<GLYPH.DATE />}
      value={messageSearchWhenRange(chips, today)}
      today={today}
      presets={whenPresets(today)}
      cleared={{ value: WHEN_PRESET.CLEARED, label: WORDS.ANY_TIME }}
      onChange={(range) => onTyped(withMessageSearchWhen(typed, range, today))}
    />
  );
}

function SearchFilters({
  typed,
  sort,
  tasks,
  places,
  onTyped,
  onSort,
}: {
  typed: string;
  sort: MessageSearchSort;
  tasks: TasksControl;
  places: readonly MessageHitPlace[];
  onTyped: (typed: string) => void;
  onSort: (sort: MessageSearchSort) => void;
}): React.JSX.Element {
  const fieldId = useId();
  const chips = useMemo(() => messageSearchChips(typed), [typed]);
  const fresh = useRef(typed === "");

  useEffect(() => {
    if (!fresh.current) return undefined;

    return focusSearchField(fieldId);
  }, [fieldId]);

  useAppCommand(APP_COMMAND.FIND, () => focusSearchField(fieldId));
  useAppCommand(APP_COMMAND.SEARCH, () => focusSearchField(fieldId), FOCUSED_OFFER);

  return (
    <>
      <SearchField
        id={fieldId}
        label={WORDS.FIELD}
        value={typed}
        placeholder={WORDS.PLACEHOLDER}
        keyShortcuts={commandKeyshortcuts(APP_COMMAND.FIND)}
        shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.FIND].chord} />}
        onChange={onTyped}
        onClear={() => onTyped("")}
      />
      <FromChip typed={typed} chips={chips} tasks={tasks} onTyped={onTyped} />
      <InChip typed={typed} chips={chips} tasks={tasks} places={places} onTyped={onTyped} />
      <ReplayUnmask>
        <WhenChip typed={typed} chips={chips} onTyped={onTyped} />
      </ReplayUnmask>
      <ReplayUnmask>
        <ChoiceBar<MessageSearchSort>
          label={WORDS.SORT}
          items={SORT_ITEMS}
          value={sort}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          onChange={onSort}
        />
      </ReplayUnmask>
    </>
  );
}

function SearchHead({
  room,
  phoneStart,
}: {
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  if (room === SHELL_ROOM.NARROW) {
    return (
      <PhoneHead
        place="search"
        start={phoneStart}
        title={WORDS.TITLE}
        titleReplayUnmasked
        end={null}
      />
    );
  }

  return (
    <div className="flex-none">
      <Toolbar title={WORDS.TITLE} titleReplayUnmasked />
    </div>
  );
}

function PlaceIcon({ place }: { place: MessageHitPlace }): React.JSX.Element {
  const [first] = place.hits;

  return first === undefined ? (
    <EntityGlyph kind={ENTITY_KIND.MESSAGE} />
  ) : (
    <MessageHitIcon hit={first.hit} />
  );
}

function HitRow({
  row,
  place,
  now,
  workspaceName,
  onOpen,
}: {
  row: MessageSearchRow;
  place: VirtualRowPlace;
  now: number;
  workspaceName: string | undefined;
  onOpen: (opening: MessageHitOpening) => void;
}): React.JSX.Element {
  if (row.kind === MESSAGE_SEARCH_ROW.PLACE) {
    return (
      <ListGroupHead
        place={place}
        leading={<PlaceIcon place={row.place} />}
        label={messageHitPlaceHeading(row.place, workspaceName)}
      />
    );
  }

  const { hit, opening } = row.opened;

  return (
    <ListRow
      place={place}
      placeKey={row.key}
      leading={<MessageHitAuthorIcon hit={hit} />}
      title={messageHitWho(hit)}
      description={
        <ContextLines before={hit.context?.before} after={hit.context?.after}>
          <Highlighted text={hit.snippet} ranges={messageHitMarks(hit)} />
        </ContextLines>
      }
      descriptionWraps
      meta={<Time at={hit.at} now={now} hint={false} />}
      onPress={() => onOpen(opening)}
    />
  );
}

function SearchRows({
  rows,
  workspaceName,
  measurements,
  onMeasurements,
  onOpen,
}: {
  rows: readonly MessageSearchRow[];
  workspaceName: string | undefined;
  measurements: VirtualRowMeasurements | undefined;
  onMeasurements: (measured: VirtualRowMeasurements) => void;
  onOpen: (opening: MessageHitOpening) => void;
}): React.JSX.Element {
  const { scroller, shiftedBy } = usePageScroll();
  const now = useMinute();
  const keys = useMemo(() => rows.map((row) => row.key), [rows]);

  return (
    <ReplayPrivate>
      <List
        label={WORDS.RESULTS}
        inset={LIST_INSET.ROW}
        run={{
          scroller,
          shiftedBy,
          keys,
          estimate: ROW_ESTIMATE_PX,
          measurements,
          onMeasurements,
          row: (index, place) => {
            const row = rows[index];

            return row === undefined ? null : (
              <HitRow
                row={row}
                place={place}
                now={now}
                workspaceName={workspaceName}
                onOpen={onOpen}
              />
            );
          },
        }}
      />
    </ReplayPrivate>
  );
}

function SearchRowsSkeleton(): React.JSX.Element {
  return (
    <List label={WORDS.RESULTS} inset={LIST_INSET.ROW}>
      {SKELETON_ROWS.map((row, at) => (
        <ListRow
          key={at}
          leading={<Skeleton kind={SKELETON_KIND.CIRCLE} width="var(--spacing-control-icon)" />}
          title={<Skeleton width={row.who} />}
          description={row.lines.map((width) => <Skeleton key={width} width={width} />)}
          descriptionWraps
        />
      ))}
    </List>
  );
}

function searchState(
  asked: boolean,
  read: ReturnType<typeof useMessageSearch>,
  rows: readonly MessageSearchRow[],
): CollectionState {
  if (!asked) return COLLECTION_STATE.EMPTY;

  if (read.failed) return COLLECTION_STATE.ERROR;

  if (rows.length > 0) return COLLECTION_STATE.READY;

  return read.reading ? COLLECTION_STATE.LOADING : COLLECTION_STATE.EMPTY;
}

function SearchPage({
  tasks,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const { messageSearch: kept } = useRoutedMemory();
  const typed = useSelector(kept, (held) => held.typed);
  const sort = useSelector(kept, (held) => held.sort);
  const [opening] = useState(() => kept.state);
  const workspaceId = tasks.workspace?.id;
  const read = useMessageSearch(typed, workspaceId, tasks.signedIn, sort);
  const hits = useMemo(() => openedMessageHits(read.hits), [read.hits]);
  const places = useMemo(() => messageHitPlaces(hits), [hits]);
  const rows = useMemo(() => messageSearchRows(places), [places]);
  const asked = messageSearchAsked(typed, readerZone()) !== undefined;
  const state = searchState(asked, read, rows);
  const open = useOpenMessageHit(tasks);
  const scroll = useRef<HTMLDivElement | null>(null);
  const restored = useRef(opening.top === 0);

  useLayoutEffect(() => {
    const box = scroll.current;

    if (restored.current || box === null || state !== COLLECTION_STATE.READY) return;
    restored.current = true;
    box.scrollTop = opening.top;
  }, [state, opening.top]);

  useEffect(() => {
    const box = scroll.current;

    if (box === null) return undefined;

    const heard = () => {
      if (!restored.current) return;
      const top = box.scrollTop;

      kept.setState((held) => (held.top === top ? held : { ...held, top }));
    };

    box.addEventListener("scroll", heard, { passive: true });

    return () => box.removeEventListener("scroll", heard);
  }, [kept]);

  const toTopOnReset = () => {
    const box = scroll.current;

    if (kept.state.top !== 0 || box === null) return;
    restored.current = true;
    box.scrollTop = 0;
  };

  const onTyped = (next: string) => {
    kept.setState((held) => keptForTyping(held, next));
    toTopOnReset();
  };

  const onSort = (next: MessageSearchSort) => {
    kept.setState((held) => keptForSort(held, next));
    toTopOnReset();
  };

  const onMeasurements = (measurements: VirtualRowMeasurements) =>
    kept.setState((held) => ({ ...held, measurements }));

  const openHit = (hitOpening: MessageHitOpening) =>
    tasks.placeLeave.arrive(() => open(hitOpening), NOTHING);

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      label={WORDS.TITLE}
      subject={workspaceId}
      scrollRef={scroll}
      toolbar={<SearchHead room={room} phoneStart={phoneStart} />}
      filtersLook={COLLECTION_FILTERS_LOOK.BANDED}
      filters={
        <SearchFilters
          typed={typed}
          sort={sort}
          tasks={tasks}
          places={places}
          onTyped={onTyped}
          onSort={onSort}
        />
      }
      state={state}
      loadingLabel={MESSAGE_SEARCH_VIEW_WORDS.RESULTS}
      skeleton={<SearchRowsSkeleton />}
      empty={
        asked ? (
          <EmptyState icon={<GLYPH.SEARCH />} title={WORDS.NONE} replayUnmasked>
            {WORDS.NONE_LINE}
          </EmptyState>
        ) : (
          <EmptyState icon={<GLYPH.SEARCH />} title={WORDS.EMPTY} replayUnmasked>
            {WORDS.EMPTY_LINE}
          </EmptyState>
        )
      }
      error={
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.MESSAGE_SEARCH_READ)}
          onRetry={read.onRetry}
          placement={ERROR_STATE_PLACEMENT.CENTERED}
        >
          {MESSAGE_HIT_WORDS.FAILED}
        </ErrorState>
      }
    >
      <SearchRows
        rows={rows}
        workspaceName={tasks.workspace?.name}
        measurements={opening.measurements}
        onMeasurements={onMeasurements}
        onOpen={openHit}
      />
    </CollectionPage>
  );
}

export function SearchPlace(): React.JSX.Element {
  const { tasks, room, phoneAccount } = useShellPlaces();

  return (
    <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
      <SearchPage tasks={tasks} room={room} phoneStart={phoneAccount} />
    </MemberDirectory>
  );
}
