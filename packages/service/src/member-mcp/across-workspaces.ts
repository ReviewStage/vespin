import { taskKeyPrefix } from "@repo/features/workspace-key";
import { ACTION_RESULT_STATUS, type WireRecord, type WireValue } from "@repo/wire";
import { Array as Arr, Effect } from "effect";

export const ACROSS_WORKSPACES_BOUNDS = {
  GROUP_ROWS: 20,
  ANSWER_CHARS: 60_000,
  CONCURRENCY: 4,
} as const;

export interface AcrossWorkspacesBounds {
  readonly groupRows: number;
  readonly answerChars: number;
}

export interface WorkspaceRead {
  readonly id: string;
  readonly slug?: string | undefined;
  readonly name: string;
}

const DEFAULT_BOUNDS: AcrossWorkspacesBounds = {
  groupRows: ACROSS_WORKSPACES_BOUNDS.GROUP_ROWS,
  answerChars: ACROSS_WORKSPACES_BOUNDS.ANSWER_CHARS,
};

function workspaceNamed({ id, slug, name }: WorkspaceRead): WireRecord {
  return { id, slug: slug ?? id, name, keyPrefix: taskKeyPrefix(name) };
}

function groupOf(answer: WireRecord, rowsKey: string, groupRows: number): WireRecord {
  const rows = answer[rowsKey];

  if (!Arr.isArray<WireValue | undefined>(rows) || rows.length <= groupRows) return answer;

  return { ...answer, [rowsKey]: rows.slice(0, groupRows), nextOffset: groupRows };
}

interface Grouped {
  readonly groups: readonly WireRecord[];
  readonly chars: number;
  readonly cut: boolean;
  readonly omitted: number;
}

const NOTHING_GROUPED: Grouped = { groups: [], chars: 0, cut: false, omitted: 0 };

function charsOf(group: WireRecord): number {
  return JSON.stringify(group).length;
}

function grouped(
  sofar: Grouped,
  workspace: WorkspaceRead,
  answer: WireRecord | undefined,
  rowsKey: string,
  bounds: AcrossWorkspacesBounds,
): Grouped {
  const named = workspaceNamed(workspace);

  const group =
    answer === undefined || sofar.cut
      ? undefined
      : { workspace: named, ...groupOf(answer, rowsKey, bounds.groupRows) };

  if (group !== undefined && sofar.chars + charsOf(group) <= bounds.answerChars) {
    return { ...sofar, groups: [...sofar.groups, group], chars: sofar.chars + charsOf(group) };
  }

  const marker = { workspace: named, cut: true };
  const chars = sofar.chars + charsOf(marker);

  return chars <= bounds.answerChars && sofar.omitted === 0
    ? { ...sofar, groups: [...sofar.groups, marker], chars, cut: true }
    : { ...sofar, cut: true, omitted: sofar.omitted + 1 };
}

export const readAcrossWorkspaces = <E, R>(
  workspaces: readonly WorkspaceRead[],
  rowsKey: string,
  read: (workspaceId: string) => Effect.Effect<WireRecord, E, R>,
  bounds: AcrossWorkspacesBounds = DEFAULT_BOUNDS,
): Effect.Effect<WireRecord, E, R> =>
  Effect.map(
    Effect.reduce(
      Arr.chunksOf(workspaces, ACROSS_WORKSPACES_BOUNDS.CONCURRENCY),
      () => NOTHING_GROUPED,
      (sofar, batch) =>
        Effect.map(
          sofar.cut
            ? Effect.succeed<readonly WireRecord[]>([])
            : Effect.forEach(batch, ({ id }) => read(id), { concurrency: "unbounded" }),
          (answers) =>
            batch.reduce<Grouped>(
              (within, workspace, place) =>
                grouped(within, workspace, answers[place], rowsKey, bounds),
              sofar,
            ),
        ),
    ),
    ({ groups, omitted }) => ({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      workspaces: groups,
      ...(omitted === 0 ? undefined : { omittedWorkspaces: omitted }),
    }),
  );
