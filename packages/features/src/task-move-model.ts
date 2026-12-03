import type { TaskSummary } from "./task-wire.js";
import { workspaceReaches } from "./tasks-model.js";
import { countWords, TERM } from "./words.js";
import { workspaceSharedWords } from "./workspace-tile.js";
import type { Workspace } from "./workspace-wire.js";

export const TASK_MOVE_WORDS = {
  TITLE: "Move to workspace",
  ACT: "Move",
  LEGEND: "Workspace",
  REFUSED: "The task could not be moved. Try again.",
  CHOOSE: "Choose a workspace.",
  RUNNING: "Moving",
} as const;

export function moveTitle(taskName: string): string {
  return `Move “${taskName}” to another workspace`;
}

export function moveVerb(chosen: Pick<Workspace, "name"> | undefined): string {
  return chosen === undefined ? TASK_MOVE_WORDS.ACT : `Move to ${chosen.name}`;
}

export const MOVE_PART = {
  WORDS: "words",
  WORKSPACE: "workspace",
} as const;

export type MovePart =
  | { readonly kind: typeof MOVE_PART.WORDS; readonly text: string }
  | { readonly kind: typeof MOVE_PART.WORKSPACE; readonly name: string };

function words(text: string): MovePart {
  return { kind: MOVE_PART.WORDS, text };
}

function named(workspace: Workspace): MovePart {
  return { kind: MOVE_PART.WORKSPACE, name: workspace.name };
}

export function moveTargets(
  workspaces: readonly Workspace[],
  task: Pick<TaskSummary, "workspaceId">,
): readonly Workspace[] {
  return workspaces.filter((workspace) => workspace.id !== task.workspaceId);
}

export function mayMoveTask(task: Pick<TaskSummary, "ownerId">, me: string | undefined): boolean {
  return task.ownerId !== undefined && (me === undefined || task.ownerId === me);
}

export function workspaceTakesTask(
  workspace: Pick<Workspace, "github">,
  repository: string | null,
): boolean {
  return repository === null || workspaceReaches(workspace, repository);
}

export function moveNoneTakesWords(repository: string): string {
  return `No other workspace can reach ${repository} on GitHub.`;
}

export function moveChosen(
  targets: readonly Workspace[],
  picked: string | undefined,
  repository: string | null,
): Workspace | undefined {
  return (
    targets.find(
      (workspace) => workspace.id === picked && workspaceTakesTask(workspace, repository),
    ) ?? targets.find((workspace) => workspaceTakesTask(workspace, repository))
  );
}

export function moveTargetLine(
  workspace: Workspace,
  repository: string | null,
  personalId: string | undefined,
): string | undefined {
  if (repository === null || workspaceReaches(workspace, repository)) {
    return workspaceSharedWords(workspace.memberCount, workspace.id === personalId);
  }

  const github =
    workspace.github === null ? "No GitHub connected" : `${workspace.github.login} on GitHub`;

  return `${github} · cannot reach ${repository}`;
}

export function moveLossParts(from: Workspace | undefined, to: Workspace): readonly MovePart[] {
  const losing = words(" lose access to it, its calls, and its agents.");

  if (from === undefined) {
    return [words("Members of its workspace who are not in "), named(to), losing];
  }

  if (from.memberCount !== undefined && from.memberCount <= 1) {
    return [words("Nobody loses access: only you are in "), named(from), words(".")];
  }

  return [words("Members of "), named(from), words(" who are not in "), named(to), losing];
}

export function moveGainParts(to: Workspace): readonly MovePart[] {
  const { memberCount } = to;

  if (memberCount === undefined) {
    return [words("Members of "), named(to), words(" can read and edit it.")];
  }

  if (memberCount <= 1) return [words("Only you can read and edit it in "), named(to), words(".")];

  return [
    words(`${countWords(memberCount, TERM.MEMBER)} in `),
    named(to),
    words(" can read and edit it."),
  ];
}

export function moveAgentsParts(to: Workspace): readonly MovePart[] {
  return [words("Its agents keep running, now in "), named(to), words(".")];
}

export function movePartsText(parts: readonly MovePart[]): string {
  return parts.map((part) => (part.kind === MOVE_PART.WORDS ? part.text : part.name)).join("");
}
