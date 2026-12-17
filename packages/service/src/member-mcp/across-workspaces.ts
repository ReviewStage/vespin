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
}

function boundedGroups(
  workspaces: readonly WorkspaceRead[],
  answers: readonly WireRecord[],
  rowsKey: string,
  bounds: AcrossWorkspacesBounds,
): readonly WireRecord[] {
  const grouped = workspaces.reduce<Grouped>(
    (sofar, workspace, place) => {
      const named = workspaceNamed(workspace);
      const answer = answers[place] ?? {};
      const group = { workspace: named, ...groupOf(answer, rowsKey, bounds.groupRows) };
      const chars = sofar.chars + JSON.stringify(group).length;
      const cut = sofar.cut || chars > bounds.answerChars;

      return cut
        ? { groups: [...sofar.groups, { workspace: named, cut: true }], chars: sofar.chars, cut }
        : { groups: [...sofar.groups, group], chars, cut };
    },
    { groups: [], chars: 0, cut: false },
  );

  return grouped.groups;
}

export const readAcrossWorkspaces = <E, R>(
  workspaces: readonly WorkspaceRead[],
  rowsKey: string,
  read: (workspaceId: string) => Effect.Effect<WireRecord, E, R>,
  bounds: AcrossWorkspacesBounds = DEFAULT_BOUNDS,
): Effect.Effect<WireRecord, E, R> =>
  Effect.map(
    Effect.forEach(workspaces, ({ id }) => read(id), {
      concurrency: ACROSS_WORKSPACES_BOUNDS.CONCURRENCY,
    }),
    (answers) => ({
      status: ACTION_RESULT_STATUS.ACCEPTED,
      workspaces: boundedGroups(workspaces, answers, rowsKey, bounds),
    }),
  );
