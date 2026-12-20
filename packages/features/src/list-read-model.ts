import { TASKS_READ, type TasksView } from "./tasks-view.js";

export const LIST_READ = {
  READING: "reading",
  READ: "read",
  FAILED: "failed",
} as const;

export type ListRead = (typeof LIST_READ)[keyof typeof LIST_READ];

export const LIST_SHOWS = {
  ROWS: "rows",
  READING: "reading",
  FAILED: "failed",
  EMPTY: "empty",
} as const;

export type ListShows = (typeof LIST_SHOWS)[keyof typeof LIST_SHOWS];

export function listRead({
  listed,
  listStatus,
  listKept,
}: Pick<TasksView, "listed" | "listStatus" | "listKept">): ListRead {
  if (listed === true) return LIST_READ.READ;

  if (listStatus === TASKS_READ.FAILED && listKept !== true) return LIST_READ.FAILED;

  return LIST_READ.READING;
}

export function listShows(rows: boolean, read: ListRead): ListShows {
  if (rows) return LIST_SHOWS.ROWS;

  if (read === LIST_READ.READ) return LIST_SHOWS.EMPTY;

  if (read === LIST_READ.FAILED) return LIST_SHOWS.FAILED;

  return LIST_SHOWS.READING;
}

export function heldListShows(rows: boolean, read: ListRead, viewHeld: boolean): ListShows {
  if (!viewHeld && read !== LIST_READ.FAILED) return LIST_SHOWS.READING;

  return listShows(rows, read);
}
