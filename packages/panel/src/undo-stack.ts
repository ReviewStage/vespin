import type { AgentAgentAnswer } from "@repo/features/agent-view";
import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
import type { LIVE_READ } from "@repo/features/live-wire";
import {
  FAILURE_SURFACE,
  type FailureAbout,
  type FailureSurface,
} from "@repo/features/shown-failure";
import type {
  Task,
  TaskAgentPin,
  TaskPriority,
  TaskStatus,
  TaskSummary,
} from "@repo/features/task-wire";
import { priorityOf, statusOf } from "@repo/features/tasks-page-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { PortActKind } from "@repo/host/contract";
import { RetryIcon, STATUS_TONE, type ToastChip } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { Store, useSelector } from "@tanstack/react-store";
import { Predicate } from "effect";
import { type ActResult, type ActVariables, askKept, KEPT, type Kept, notKept } from "./act.js";
import type { ShownFailure } from "./failure-report.js";
import { showToast, type ToastNotice, withdrawToast } from "./toast.js";

const MAX_ENTRIES = 50;

const UNDO_LABEL = "Undo";

export const UNDO_RAN = {
  APPLIED: "applied",
  CHANGED: "changed",
  REFUSED: "refused",
} as const;

export type UndoRan = (typeof UNDO_RAN)[keyof typeof UNDO_RAN];

type UndoRun =
  | { readonly ran: typeof UNDO_RAN.APPLIED | typeof UNDO_RAN.CHANGED }
  | {
      readonly ran: typeof UNDO_RAN.REFUSED;
      readonly failure: ShownFailure;
      readonly words?: string;
      readonly action?: ToastAction;
    };

const APPLIED_RUN: UndoRun = { ran: UNDO_RAN.APPLIED };

const CHANGED_RUN: UndoRun = { ran: UNDO_RAN.CHANGED };

type ToastAction = NonNullable<ToastNotice["action"]>;

interface UndoEntry {
  readonly words: string;
  readonly chip?: ToastChip | undefined;
  readonly undo: () => Promise<UndoRun>;
  readonly redo?: () => Promise<UndoRun>;
  readonly claim?: () => void;
  readonly subject?: string | undefined;
}

interface UndoLine {
  readonly undo: readonly UndoEntry[];
  readonly redo: readonly UndoEntry[];
}

const UNDO_WAY = {
  UNDO: "undo",
  REDO: "redo",
} as const satisfies Record<string, keyof UndoLine & keyof UndoEntry>;

type UndoWay = (typeof UNDO_WAY)[keyof typeof UNDO_WAY];

const BACK_WAY = {
  [UNDO_WAY.UNDO]: UNDO_WAY.REDO,
  [UNDO_WAY.REDO]: UNDO_WAY.UNDO,
} as const satisfies Record<UndoWay, UndoWay>;

const DONE_WORDS = {
  [UNDO_WAY.UNDO]: "Undone",
  [UNDO_WAY.REDO]: "Redone",
} as const satisfies Record<UndoWay, string>;

const DONE_GLYPH = {
  [UNDO_WAY.UNDO]: GLYPH.GO_BACK,
  [UNDO_WAY.REDO]: RetryIcon,
} as const satisfies Record<UndoWay, () => React.JSX.Element>;

const CHANGED_WORDS = {
  [UNDO_WAY.UNDO]: "Not undone, as it has changed since.",
  [UNDO_WAY.REDO]: "Not redone, as it has changed since.",
} as const satisfies Record<UndoWay, string>;

const REFUSED_WORDS = {
  [UNDO_WAY.UNDO]: "The change could not be undone. Try again.",
  [UNDO_WAY.REDO]: "The change could not be redone. Try again.",
} as const satisfies Record<UndoWay, string>;

const EMPTY_LINE: UndoLine = { undo: [], redo: [] };

const undoLine = new Store<UndoLine>(EMPTY_LINE);

let turn: Promise<UndoRan | undefined> = Promise.resolve(undefined);

let generation = 0;

const undoToastSubjects = new WeakMap<UndoEntry, string>();

function lineNow(): UndoLine {
  return undoLine.state;
}

function stacked(entries: readonly UndoEntry[], entry: UndoEntry): readonly UndoEntry[] {
  const next = [...entries, entry];

  for (const off of next.slice(0, -MAX_ENTRIES)) {
    const subject = undoToastSubjects.get(off);

    if (subject !== undefined) withdrawToast(subject);
  }

  return next.slice(-MAX_ENTRIES);
}

function undoToast(words: string, undo: () => void): ToastNotice {
  return {
    words,
    tone: STATUS_TONE.COMPLETE,
    action: { label: UNDO_LABEL, onPress: undo, replayUnmasked: true },
  };
}

function doneToast(words: string): ToastNotice {
  return { words, tone: STATUS_TONE.COMPLETE };
}

function said(entry: UndoEntry, way: UndoWay, run: UndoRun, keyed: boolean): void {
  if (run.ran === UNDO_RAN.REFUSED) {
    const saying = {
      words: run.words ?? REFUSED_WORDS[way],
      tone: STATUS_TONE.DANGER,
      failure: run.failure,
      replayUnmasked: run.words !== undefined,
    } as const;

    showToast(run.action === undefined ? saying : { ...saying, action: run.action });

    return;
  }

  if (run.ran === UNDO_RAN.CHANGED) {
    showToast({ words: CHANGED_WORDS[way], tone: STATUS_TONE.ATTENTION });

    return;
  }

  if (!keyed) return;
  showToast({
    words: `${DONE_WORDS[way]}: ${entry.words}`,
    tone: STATUS_TONE.COMPLETE,
    glyph: DONE_GLYPH[way],
    chip: entry.chip,
  });
}

function ran(entry: UndoEntry, way: UndoWay, keyed: boolean): Promise<UndoRan | undefined> {
  const line = lineNow();
  const go = entry[way];

  if (go === undefined || !line[way].includes(entry)) return Promise.resolve(undefined);

  if (way === UNDO_WAY.UNDO) entry.claim?.();
  undoLine.setState(() => ({ ...line, [way]: line[way].filter((each) => each !== entry) }));
  const asked = generation;

  const run = turn.then(() => {
    if (asked !== generation) return undefined;

    return go().then((answered) => {
      if (asked !== generation) return answered.ran;
      const back = BACK_WAY[way];

      if (answered.ran === UNDO_RAN.APPLIED && entry[back] !== undefined) {
        const now = lineNow();
        undoLine.setState(() => ({ ...now, [back]: stacked(now[back], entry) }));
      }

      said(entry, way, answered, keyed);

      return answered.ran;
    });
  });

  turn = run.catch(() => undefined);

  return run;
}

function ranNewest(way: UndoWay): Promise<UndoRan | undefined> {
  const newest = lineNow()[way].at(-1);

  return newest === undefined ? Promise.resolve(undefined) : ran(newest, way, true);
}

function undoable(entry: UndoEntry): ToastNotice {
  const press = () => void ran(entry, UNDO_WAY.UNDO, false);
  const subject = entry.subject ?? crypto.randomUUID();
  undoToastSubjects.set(entry, subject);
  const { undo } = lineNow();
  undoLine.setState(() => ({ undo: stacked(undo, entry), redo: [] }));

  return { ...undoToast(entry.words, press), chip: entry.chip, subject };
}

export function undoLast(): Promise<UndoRan | undefined> {
  return ranNewest(UNDO_WAY.UNDO);
}

export function redoLast(): Promise<UndoRan | undefined> {
  return ranNewest(UNDO_WAY.REDO);
}

export interface UndoWaits {
  readonly undoes: boolean;
  readonly redoes: boolean;
}

export function useUndoWaits(): UndoWaits {
  const undoes = useSelector(undoLine, (line) => line.undo.length > 0);
  const redoes = useSelector(undoLine, (line) => line.redo.length > 0);

  return { undoes, redoes };
}

export function withdrawUndo(subject: string): void {
  withdrawToast(subject);
  const kept = (entry: UndoEntry) => entry.subject !== subject;
  undoLine.setState((now) => ({ undo: now.undo.filter(kept), redo: now.redo.filter(kept) }));
}

export const TOAST_ONLY_UNDO = {
  VERSION_RESTORE: { replayUnmasked: true },
  AGENT_ARCHIVE: { replayUnmasked: true },
} as const;

export type ToastOnlyUndo = (typeof TOAST_ONLY_UNDO)[keyof typeof TOAST_ONLY_UNDO];

export function toastOnlyUndo(write: ToastOnlyUndo, words: string, undo: () => void): ToastNotice {
  return { ...undoToast(words, undo), replayUnmasked: write.replayUnmasked };
}

export function forgetUndo(): void {
  generation += 1;
  undoLine.setState(() => EMPTY_LINE);
}

type RowSend<Kind extends PortActKind> = (
  variables: ActVariables<Kind>,
) => Promise<ActResult<Kind>>;

export interface RowWrite<Rows, Fields extends object, Kind extends PortActKind> {
  readonly read: (rows: Rows, id: string) => Fields | undefined;
  readonly readNow?: (id: string) => Promise<Fields | undefined>;
  readonly holds: (now: Fields, wanted: Fields) => boolean;
  readonly kind: Kind;
  readonly send: (send: RowSend<Kind>, id: string, fields: Fields) => Promise<Kept>;
  readonly unmasked: boolean;
  readonly surface: FailureSurface;
  readonly refused?: (id: string, sent: Fields, kept: number, refused: number) => RowRefusal;
}

interface RowRefusal {
  readonly words: string;
  readonly about?: FailureAbout;
}

export interface RowDoors<Rows, Kind extends PortActKind> {
  readonly rows: () => Rows;
  readonly send: RowSend<Kind>;
}

export interface RowAsked<Fields extends object> {
  readonly id: string;
  readonly after: Fields;
}

interface RowChange<Fields extends object> {
  readonly id: string;
  readonly before: Fields;
  readonly after: Fields;
}

export interface PressedRows {
  readonly drawn: boolean;
  readonly keep: (words: string, kept?: (id: string) => boolean) => ToastNotice | undefined;
}

function fieldsLike<Fields extends object>(whole: Fields, like: Fields): Fields {
  const kept: Partial<Fields> = {};

  for (const key in like) {
    if (Object.hasOwn(like, key)) kept[key] = whole[key];
  }

  // SAFETY: each key is one of `like`'s own, so the fields kept are of `Fields`, as `like` is.
  return kept as Fields;
}

function holdsEach<Fields extends object>(now: Fields, wanted: Fields): boolean {
  for (const key in wanted) {
    if (Object.hasOwn(wanted, key) && !Object.is(now[key], wanted[key])) return false;
  }

  return true;
}

function dueRun<Change>(
  changes: readonly Change[],
  due: (change: Change) => boolean,
  send: (change: Change) => Promise<UndoRun>,
): Promise<UndoRun> {
  const sent = changes.filter(due);

  if (sent.length === 0) return Promise.resolve(CHANGED_RUN);

  return Promise.all(sent.map(send)).then(
    (runs) => runs.find((run) => run.ran === UNDO_RAN.REFUSED) ?? APPLIED_RUN,
  );
}

function rowsRun<Rows, Fields extends object, Kind extends PortActKind>(
  write: RowWrite<Rows, Fields, Kind>,
  doors: RowDoors<Rows, Kind>,
  changes: readonly RowChange<Fields>[],
  from: (change: RowChange<Fields>) => Fields,
  to: (change: RowChange<Fields>) => Fields,
): Promise<UndoRun> {
  const since = generation;
  const drawnFirst = doors.rows();

  const keptOf = (id: string): Promise<Fields | undefined> =>
    write.read(drawnFirst, id) !== undefined || write.readNow === undefined
      ? Promise.resolve(undefined)
      : write.readNow(id).catch(() => undefined);

  return Promise.all(changes.map((change) => keptOf(change.id))).then((kept) => {
    if (since !== generation) return CHANGED_RUN;
    const rows = doors.rows();

    const sent = changes.filter((change, at) => {
      const now = write.read(rows, change.id) ?? kept[at];

      return now !== undefined && write.holds(now, from(change));
    });

    return rowsSent(write, doors, sent, to);
  });
}

function rowsSent<Rows, Fields extends object, Kind extends PortActKind>(
  write: RowWrite<Rows, Fields, Kind>,
  doors: RowDoors<Rows, Kind>,
  sent: readonly RowChange<Fields>[],
  to: (change: RowChange<Fields>) => Fields,
): Promise<UndoRun> {
  if (sent.length === 0) return Promise.resolve(CHANGED_RUN);

  return Promise.all(sent.map((change) => write.send(doors.send, change.id, to(change)))).then(
    (answers): UndoRun => {
      const at = answers.findIndex((answer) => !answer.kept);
      const first = answers[at];
      const change = sent[at];

      if (first === undefined || first.kept || change === undefined) return APPLIED_RUN;
      const refused = answers.filter((answer) => !answer.kept).length;
      const said = write.refused?.(change.id, to(change), answers.length - refused, refused);

      return {
        ran: UNDO_RAN.REFUSED,
        failure: { surface: write.surface, cause: first.cause, about: said?.about },
        ...(said === undefined ? undefined : { words: said.words }),
      };
    },
  );
}

export function pressRows<Rows, Fields extends object, Kind extends PortActKind>(
  write: RowWrite<Rows, Fields, Kind>,
  doors: RowDoors<Rows, Kind>,
  asked: readonly RowAsked<Fields>[],
): PressedRows {
  const since = generation;
  const rows = doors.rows();

  const changes = asked.flatMap(({ id, after }): readonly RowChange<Fields>[] => {
    const now = write.read(rows, id);

    return now === undefined ? [] : [{ id, before: fieldsLike(now, after), after }];
  });

  return {
    drawn: changes.length > 0,
    keep: (words, kept = () => true) => {
      if (since !== generation) return undefined;
      const landed = changes.filter((change) => kept(change.id));

      if (landed.length === 0) return { ...doneToast(words), replayUnmasked: write.unmasked };

      const toast = undoable({
        words,
        undo: () =>
          rowsRun(
            write,
            doors,
            landed,
            (each) => each.after,
            (each) => each.before,
          ),
        redo: () =>
          rowsRun(
            write,
            doors,
            landed,
            (each) => each.before,
            (each) => each.after,
          ),
      });

      return { ...toast, replayUnmasked: write.unmasked };
    },
  };
}

export interface UndoWrite<Rows, Asked, Change, Kind extends PortActKind, Answer> {
  readonly words: string | ((change: Change) => string);
  readonly glyph?: ToastNotice["glyph"];
  readonly unmasked: (change: Change) => boolean;
  readonly kind: Kind;
  readonly read: (rows: Rows, asked: Asked) => Change | undefined;
  readonly act: (send: RowSend<Kind>, change: Change, rows: Rows) => Promise<Answer>;
  readonly undo: (send: RowSend<Kind>, change: Change, rows: Rows) => Promise<Answer>;
  readonly holds: (rows: Rows, change: Change) => boolean;
  readonly undone: (rows: Rows, change: Change) => boolean;
  readonly refused: (answer: Answer) => string | undefined;
  readonly surface: FailureSurface;
  readonly about?: (change: Change) => FailureAbout;
  readonly cause?: (answer: Answer) => ShownFailure["cause"];
}

function writeFailure<Rows, Asked, Change, Kind extends PortActKind, Answer>(
  write: UndoWrite<Rows, Asked, Change, Kind, Answer>,
  change: Change,
  answer: Answer,
): ShownFailure {
  const cause = write.cause === undefined ? answer : write.cause(answer);

  return { surface: write.surface, cause, about: write.about?.(change) };
}

function answeredRun<Rows, Asked, Change, Kind extends PortActKind, Answer>(
  write: UndoWrite<Rows, Asked, Change, Kind, Answer>,
  change: Change,
  answer: Answer,
): UndoRun {
  const words = write.refused(answer);

  return words === undefined
    ? APPLIED_RUN
    : { ran: UNDO_RAN.REFUSED, words, failure: writeFailure(write, change, answer) };
}

export function pressWrite<Rows, Asked, Change, Kind extends PortActKind, Answer>(
  write: UndoWrite<Rows, Asked, Change, Kind, Answer>,
  doors: RowDoors<Rows, Kind>,
  asked: Asked,
  say: (notice: ToastNotice) => void = showToast,
): Promise<boolean> {
  const change = write.read(doors.rows(), asked);

  if (change === undefined) return Promise.resolve(false);
  const keep = keepWrite(write, doors, say);

  return write.act(doors.send, change, doors.rows()).then((answer) => {
    const refusal = write.refused(answer);

    if (refusal !== undefined) {
      say({
        replayUnmasked: true,
        words: refusal,
        tone: STATUS_TONE.DANGER,
        failure: writeFailure(write, change, answer),
      });

      return false;
    }

    keep(change);

    return true;
  });
}

export function keepWrite<Rows, Asked, Change, Kind extends PortActKind, Answer>(
  write: UndoWrite<Rows, Asked, Change, Kind, Answer>,
  doors: RowDoors<Rows, Kind>,
  say: (notice: ToastNotice) => void = showToast,
): (change: Change) => void {
  const since = generation;

  return (change) => {
    if (since === generation) keptWrite(write, doors, change, say);
  };
}

function keptWrite<Rows, Asked, Change, Kind extends PortActKind, Answer>(
  write: UndoWrite<Rows, Asked, Change, Kind, Answer>,
  doors: RowDoors<Rows, Kind>,
  change: Change,
  say: (notice: ToastNotice) => void,
): void {
  const run = (
    due: (rows: Rows, change: Change) => boolean,
    send: (send: RowSend<Kind>, change: Change, rows: Rows) => Promise<Answer>,
  ) =>
    dueRun(
      [change],
      (each) => due(doors.rows(), each),
      (each) =>
        send(doors.send, each, doors.rows()).then((answer) => answeredRun(write, each, answer)),
    );

  const words = Predicate.isString(write.words) ? write.words : write.words(change);

  const toast = undoable({
    words,
    undo: () => run(write.holds, write.undo),
    redo: () => run(write.undone, write.act),
  });

  say({ ...toast, glyph: write.glyph, replayUnmasked: write.unmasked(change) });
}

interface TakeBackRefusal {
  readonly words: string;
  readonly failure: ShownFailure;
}

export interface TakeBackActRefusal extends TakeBackRefusal {
  readonly whole: boolean;
}

export interface TakeBackUndoRefusal<Change> extends TakeBackRefusal {
  readonly retry?: { readonly label: string; readonly change: Change };
}

export interface TakeBackWrite<Doors, Change, Answer, TakenBack> {
  readonly words: (change: Change) => string;
  readonly glyph?: ToastNotice["glyph"];
  readonly chip?: (change: Change) => ToastChip | undefined;
  readonly unmasked: (change: Change) => boolean;
  readonly act: (doors: Doors, change: Change) => Promise<Answer>;
  readonly undo: (doors: Doors, change: Change) => Promise<TakenBack>;
  readonly refused: (change: Change, answer: Answer) => TakeBackActRefusal | undefined;
  readonly unheld: (
    change: Change,
    takenBack: TakenBack,
  ) => TakeBackUndoRefusal<Change> | undefined;
}

export function pressTakeBack<Doors, Change, Answer, TakenBack>(
  write: TakeBackWrite<Doors, Change, Answer, TakenBack>,
  doors: Doors,
  change: Change,
): Promise<boolean> {
  let taken = false;
  const answered = write.act(doors, change);

  const entry: UndoEntry = {
    words: write.words(change),
    chip: write.chip?.(change),
    claim: () => {
      taken = true;
    },
    undo: () => takeBack(change),
  };

  const takeBack = (among: Change): Promise<UndoRun> =>
    write.undo(doors, among).then((takenBack): UndoRun => {
      const refusal = write.unheld(among, takenBack);

      if (refusal === undefined) return APPLIED_RUN;
      const { words, failure, retry } = refusal;

      if (retry === undefined) return { ran: UNDO_RAN.REFUSED, words, failure };

      const again = () =>
        void takeBack(retry.change).then((run) => said(entry, UNDO_WAY.UNDO, run, false));

      return {
        ran: UNDO_RAN.REFUSED,
        words,
        failure,
        action: { label: retry.label, replayUnmasked: true, onPress: again },
      };
    });

  showToast({
    ...undoable(entry),
    glyph: write.glyph,
    replayUnmasked: write.unmasked(change),
  });

  return answered.then((answer) => {
    const refusal = write.refused(change, answer);

    if (refusal === undefined) return false;

    if (taken) return true;

    if (refusal.whole) {
      undoLine.setState((now) => ({ ...now, undo: now.undo.filter((each) => each !== entry) }));
    }

    showToast({
      replayUnmasked: true,
      words: refusal.words,
      tone: STATUS_TONE.DANGER,
      failure: refusal.failure,
    });

    return true;
  });
}

export interface LocalWrite<Doors, Change> {
  readonly words: string;
  readonly glyph?: ToastNotice["glyph"];
  readonly unmasked: (change: Change) => boolean;
  readonly act: (doors: Doors, change: Change) => void;
  readonly undo: (doors: Doors, change: Change) => void;
  readonly holds: (doors: Doors, change: Change) => boolean;
  readonly undone: (doors: Doors, change: Change) => boolean;
}

export function pressLocal<Doors, Change>(
  write: LocalWrite<Doors, Change>,
  doors: () => Doors,
  change: Change,
  subject?: string,
): void {
  write.act(doors(), change);

  const run = (
    due: (doors: Doors, change: Change) => boolean,
    make: (doors: Doors, change: Change) => void,
  ) =>
    dueRun(
      [change],
      (each) => due(doors(), each),
      (each) => {
        make(doors(), each);

        return Promise.resolve(APPLIED_RUN);
      },
    );

  const toast = undoable({
    words: write.words,
    undo: () => run(write.holds, write.undo),
    redo: () => run(write.undone, write.act),
    subject,
  });

  showToast({
    ...toast,
    glyph: write.glyph,
    replayUnmasked: write.unmasked(change),
    ...(subject === undefined ? undefined : { subject }),
  });
}

export interface TaskRows {
  readonly listed: (taskId: string) => TaskSummary | undefined;
  readonly agents: () => readonly ListedAgent[] | undefined;
  readonly agentPins: readonly TaskAgentPin[];
  readonly activeTaskId: string | undefined;
  readonly held: AppStateSnapshot[typeof LIVE_READ.HELD_TASK] | undefined;
}

export function heldTask({ held }: Pick<TaskRows, "held">, taskId: string): Task | undefined {
  const rows = held?.[taskId]?.rows;

  return rows !== undefined && "task" in rows ? rows.task : undefined;
}

export function drawnTask(rows: TaskRows, taskId: string): TaskSummary | undefined {
  return rows.listed(taskId) ?? heldTask(rows, taskId);
}

interface PinFields {
  readonly pinned: boolean;
  readonly position: string | null;
}

interface StandingFields {
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly assignee?: NonNullable<TaskSummary["assignee"]> | null;
  readonly manager?: NonNullable<TaskSummary["manager"]> | null;
}

function agentKept(asked: Promise<AgentAgentAnswer>): Promise<Kept> {
  return asked.then((answer) => ("agent" in answer ? KEPT : notKept(answer)), notKept);
}

function agentPin(rows: TaskRows, agentId: string): PinFields | undefined {
  if (!(rows.agents() ?? []).some((agent) => agent.id === agentId)) return undefined;
  const pin = rows.agentPins.find((each) => each.agentId === agentId);

  return { pinned: pin !== undefined, position: pin?.pinPosition ?? null };
}

function pinSent({ pinned, position }: PinFields): { pinned: boolean; position?: string } {
  return pinned && position !== null ? { pinned, position } : { pinned };
}

export const ROW_WRITE = {
  TASK_RENAME: {
    read: (rows, taskId) => {
      const task = drawnTask(rows, taskId);

      return task === undefined ? undefined : { name: task.name };
    },
    holds: holdsEach,
    kind: ACT_KIND.TASKS_RENAME,
    send: (send, taskId, { name }) => askKept(send({ taskId, name })),
    unmasked: true,
    surface: FAILURE_SURFACE.TASK_RENAME,
  } satisfies RowWrite<TaskRows, { readonly name: string }, typeof ACT_KIND.TASKS_RENAME>,
  TASK_STANDING: {
    read: (rows, taskId) => {
      const task = drawnTask(rows, taskId);

      if (task === undefined) return undefined;

      return {
        status: statusOf(task),
        priority: priorityOf(task),
        assignee: task.assignee ?? null,
        manager: task.manager ?? null,
      };
    },
    holds: ({ assignee, manager, ...now }, { assignee: wanted, manager: wantedManager, ...rest }) =>
      holdsEach(now, rest) &&
      (wanted === undefined || (assignee?.userId ?? null) === (wanted?.userId ?? null)) &&
      (wantedManager === undefined ||
        (manager?.agentId ?? null) === (wantedManager?.agentId ?? null)),
    kind: ACT_KIND.TASKS_SET_STANDING,
    send: (send, taskId, { assignee, manager, ...standing }) =>
      askKept(
        send({
          taskId,
          ...standing,
          ...(assignee === undefined
            ? undefined
            : assignee === null
              ? { assigneeId: null }
              : { assigneeId: assignee.userId, assigneeName: assignee.name }),
          ...(manager === undefined
            ? undefined
            : manager === null
              ? { managerAgentId: null }
              : { managerAgentId: manager.agentId, manager }),
        }),
      ),
    unmasked: true,
    surface: FAILURE_SURFACE.TASK_STANDING,
  } satisfies RowWrite<TaskRows, StandingFields, typeof ACT_KIND.TASKS_SET_STANDING>,
  TASK_PIN: {
    read: (rows, taskId) => {
      const task = drawnTask(rows, taskId);

      if (task === undefined) return undefined;

      return { pinned: task.pinnedAt !== undefined, position: task.pinPosition ?? null };
    },
    holds: holdsEach,
    kind: ACT_KIND.TASKS_PIN,
    send: (send, taskId, pin) => askKept(send({ taskId, ...pinSent(pin) })),
    unmasked: true,
    surface: FAILURE_SURFACE.TASK_MARK,
  } satisfies RowWrite<TaskRows, PinFields, typeof ACT_KIND.TASKS_PIN>,
  AGENT_PIN: {
    read: agentPin,
    holds: holdsEach,
    kind: ACT_KIND.AGENTS_PIN,
    send: (send, agentId, pin) => agentKept(send({ agentId, ...pinSent(pin) })),
    unmasked: true,
    surface: FAILURE_SURFACE.AGENT_PIN,
  } satisfies RowWrite<TaskRows, PinFields, typeof ACT_KIND.AGENTS_PIN>,
  AGENT_ARCHIVE: {
    read: (agents, agentId) => {
      const agent = agents.find((each) => each.id === agentId);

      return agent === undefined ? undefined : { archived: agent.archivedAt !== undefined };
    },
    holds: holdsEach,
    kind: ACT_KIND.AGENTS_ARCHIVE,
    send: (send, agentId, { archived }) => agentKept(send({ agentId, archived })),
    unmasked: true,
    surface: FAILURE_SURFACE.AGENT_ARCHIVE,
  } satisfies RowWrite<
    readonly AgentSummary[],
    { readonly archived: boolean },
    typeof ACT_KIND.AGENTS_ARCHIVE
  >,
} as const;
