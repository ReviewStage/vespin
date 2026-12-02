/**
 * handed-task.ts -- the task row a page hands the sheet it opens over that task, so the sheet draws it on its first frame while its own read of the kept rows is still on its way.
 *
 * A sheet reads its task by id (`useTaskRow`), a live query over the
 * phone's kept rows that answers a few frames after the sheet mounts, so a
 * sheet that drew only what that read held said Task not found, or drew
 * nothing, until it did. The page that opens a sheet already draws the task,
 * so it hands its row over as it opens it (`useHandTask`), and the sheet
 * draws that row only until the list's read of the task answers, as Slack
 * draws a channel from the row the reader tapped. Note that the read's row
 * always wins once it stands, and a read that answered without the task, one
 * deleted since, lets the hand go, so a handed row is never drawn over the
 * list's word. One row is held at a time, the last handed, since one sheet
 * opens at a time; only for the account that handed it; and only once, by
 * the sheet it was handed to, within a few seconds of the hand, so a link
 * opening a sheet later, after a sign-out or a switch, never draws what an
 * earlier session handed.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { TaskSummary } from "@repo/features/task-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskRowRead } from "./task-windows.js";

/** How long a hand waits for the sheet it opens, in milliseconds: well past a push's mount, and far short of any sign-out and back. */
const HAND_LIFE_MILLIS = 3000;

/** The row the last door handed over, as it drew it then, the account it drew it for, and when. */
interface Handed {
  readonly accountId: string;
  readonly task: TaskSummary;
  readonly at: number;
}

/** The last hand; none before any door handed a row. */
let handed: Handed | undefined;

/** Whether a hand made at `at` is still waiting for its sheet; never one the clock stands before, as after the device's clock was set back. */
function handedLately(at: number): boolean {
  const age = Date.now() - at;

  return age >= 0 && age <= HAND_LIFE_MILLIS;
}

/** Lets go of any hand as the session ends, beside the app's other sign-out clears, so no sheet of a later session draws it. */
export function useHandedTaskSignOut(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) handed = undefined;
  }, [signedIn]);
}

/** The account signed in, which a hand is held for; none while signed out. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** Hands a task as the page draws it to the sheet a door opens over it next, for the account signed in; nothing while none is. */
export function useHandTask(): (task: TaskSummary) => void {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useCallback(
    (task) => {
      handed = accountId === undefined ? undefined : { accountId, task, at: Date.now() };
    },
    [accountId],
  );
}

/**
 * The row that stands for the task `taskId` names while the sheet's own
 * read of it is on its way: the list's row once its read answers with it,
 * so a sheet whose fuller read still reads the rows around the task keeps
 * drawing it; the row handed as the sheet opened while the list's read has
 * not answered; and none once that read answers without the task, or where
 * the door handed none, handed another task, or handed it for another
 * account than the one signed in. Note that the hand is taken once, as the
 * sheet mounts, so a later door's hand never moves a sheet already open.
 */
export function useHandedTask(taskId: string | undefined): TaskSummary | undefined {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const read = useTaskRowRead(taskId);

  const [taken] = useState(() =>
    taskId !== undefined &&
    handed !== undefined &&
    handed.accountId === accountId &&
    handed.task.id === taskId &&
    handedLately(handed.at)
      ? handed
      : undefined,
  );

  // Note that a hand is taken once: the sheet that took it lets it go, so no later open draws from it.
  useEffect(() => {
    if (taken !== undefined && handed === taken) handed = undefined;
  }, [taken]);

  return read.row ?? (read.answered ? undefined : taken?.task);
}
