import { type SettledPageCursor, TASK_LIVE_WINDOW_MILLIS } from "./task-list-live.js";
import type { tasksSettledPageAnswerSchema, tasksSettledPageParamsSchema } from "./tasks-view.js";

export type SettledPageAnswer<Cursor> =
  | { readonly next?: Cursor | undefined }
  | { readonly failure: string };

export type SettledPageAsk<Cursor> = (
  scope: string,
  before: Cursor | undefined,
) => Promise<SettledPageAnswer<Cursor>>;

interface ScopePaging<Cursor> {
  readonly scope: string;
  next: Cursor | undefined;
  last: boolean;
  reading: boolean;
  failed: boolean;
  endWhileReading: boolean;
}

export interface SettledPages {
  readonly onRunEnd: (atEnd: boolean) => void;
  readonly onDrawn: (drawsSettled: boolean) => void;
}

export interface SettledPaging<Cursor> extends SettledPages {
  readonly show: (scope: string | undefined) => void;
  readonly more: (scope: string, next: Cursor) => void;
  readonly retry: () => void;
  readonly resume: () => void;
}

export interface SettledReach<Cursor> {
  readonly within: (next: Cursor) => boolean;
  readonly drawnAlready: (next: Cursor) => boolean;
}

export function settledPaging<Cursor>(
  ask: SettledPageAsk<Cursor>,
  onFailed?: (failed: boolean) => void,
  reach?: SettledReach<Cursor>,
): SettledPaging<Cursor> {
  let paging: ScopePaging<Cursor> | undefined;
  let drawsNone = false;
  let atEnd = false;

  const setFailed = (held: ScopePaging<Cursor>, failed: boolean): void => {
    if (held.failed === failed || paging !== held) return;
    held.failed = failed;
    onFailed?.(failed);
  };

  const read = (held: ScopePaging<Cursor>): void => {
    if (held.reading || held.last) return;

    if (held.next !== undefined && reach?.within(held.next) === false) return;
    held.reading = true;
    held.endWhileReading = false;
    setFailed(held, false);

    const before = held.next;

    void ask(held.scope, before)
      .then((answer) => ("failure" in answer ? false : answer))
      .catch(() => false as const)
      .then((answer) => {
        held.reading = false;

        if (answer === false) {
          setFailed(held, true);

          return;
        }

        held.next = answer.next;
        held.last = answer.next === undefined;

        const addedNone =
          before !== undefined &&
          answer.next !== undefined &&
          reach?.drawnAlready(answer.next) === true;

        const wants = held.endWhileReading || drawsNone || addedNone;

        if (wants && paging === held) read(held);
      });
  };

  const show = (scope: string | undefined): void => {
    if (scope === undefined) {
      if (paging?.failed) onFailed?.(false);
      paging = undefined;

      return;
    }

    if (paging?.scope === scope) return;

    if (paging?.failed) onFailed?.(false);

    const held: ScopePaging<Cursor> = {
      scope,
      next: undefined,
      last: false,
      reading: false,
      failed: false,
      endWhileReading: false,
    };

    paging = held;
    read(held);
    held.endWhileReading = atEnd;
  };

  const onRunEnd = (end: boolean): void => {
    atEnd = end;
    const held = paging;

    if (held === undefined) return;

    if (held.reading) {
      held.endWhileReading = end;

      return;
    }

    if (end) read(held);
  };

  const onDrawn = (drawsSettled: boolean): void => {
    drawsNone = !drawsSettled;
    const held = paging;

    if (drawsSettled || held === undefined) return;
    read(held);
  };

  const retry = (): void => {
    if (paging?.failed) read(paging);
  };

  const resume = (): void => {
    if (paging !== undefined && (atEnd || drawsNone)) read(paging);
  };

  const more = (scope: string, next: Cursor): void => {
    const held = paging;

    if (held?.scope !== scope || !held.last || held.reading) return;
    held.next = next;
    held.last = false;

    if (atEnd || drawsNone) read(held);
  };

  return { show, more, onRunEnd, onDrawn, retry, resume };
}

type TasksSettledPage = typeof tasksSettledPageParamsSchema.Type;

export function tasksSettledPageAsk(
  act: (page: TasksSettledPage) => Promise<typeof tasksSettledPageAnswerSchema.Type>,
): SettledPageAsk<SettledPageCursor> {
  return (workspaceId, before) =>
    act({ workspaceId, ...(before === undefined ? undefined : { before }) });
}

export function tasksSettledReach(millis: () => number): SettledReach<SettledPageCursor> {
  const since = (span: number) => (next: SettledPageCursor) => next.finishedAt >= Date.now() - span;

  return {
    within: (next) => since(millis())(next),
    drawnAlready: since(TASK_LIVE_WINDOW_MILLIS),
  };
}
