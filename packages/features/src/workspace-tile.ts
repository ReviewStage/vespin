import { NEW_WORKSPACE_WORDS } from "./workspace-settings-words.js";

export const WORKSPACE_SWITCHER_WORDS = {
  MENU: "Workspaces",
  HEAD_MENU: "Workspace",
  UNREAD: "Your workspace",
  NEW_WORKSPACE: NEW_WORKSPACE_WORDS.TITLE,
  WORKSPACE_SETTINGS: "Workspace settings",
  INVITE_PEOPLE: NEW_WORKSPACE_WORDS.INVITE,
  ADMIN: "Admin",
  PERSONAL: "Personal workspace",
  WAITING_ELSEWHERE: "Waiting in another workspace",
} as const;

const LINE_JOIN = " · ";

function waitingWords(count: number): string {
  return `${count} waiting`;
}

export function workspaceSharedWords(
  count: number | undefined,
  personal: boolean,
): string | undefined {
  if (count === undefined) return undefined;

  if (count <= 1) return personal ? WORKSPACE_SWITCHER_WORDS.PERSONAL : "1 member";

  return `${count} members`;
}

export interface WaitingInOthers {
  readonly counts: readonly number[];
  readonly elsewhere: boolean;
}

export function waitingInOthers(
  ids: readonly string[],
  chosenId: string,
  totalOf: (id: string) => number,
): WaitingInOthers {
  const counts = ids.map((id) => (id === chosenId ? 0 : totalOf(id)));

  return { counts, elsewhere: counts.some((count) => count > 0) };
}

export function workspaceSwitcherLine(
  shared: string | undefined,
  waiting: number,
): string | undefined {
  const parts = [shared, waiting > 0 ? waitingWords(waiting) : undefined].filter(
    (part) => part !== undefined,
  );

  return parts.length === 0 ? undefined : parts.join(LINE_JOIN);
}

export function workspaceTileWords(
  name: string,
  shared: string | undefined,
  waiting: number,
): string {
  return [name, shared, waiting > 0 ? waitingWords(waiting) : undefined]
    .filter((part) => part !== undefined)
    .join(", ");
}
