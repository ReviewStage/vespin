import { signedInAccountId } from "@repo/credentials/snapshot";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectAppSettingsView } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { modelsQuery, useRead } from "@repo/host/react";
import {
  SETUP_GATE,
  type SetupGate,
  setupGate,
  setupInvitedOf,
  setupMayCome,
  setupPlaceFrom,
} from "@repo/settings";

import { useEffect, useState } from "react";
import { useAppState, useWorkspaces } from "../host/use-app-state.js";
import { useTaskListHoldsAnyTask } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { forgetStoredSetupPlace, useStoredSetupPlace } from "./setup-place.js";

const selectListRead = (state: AppStateSnapshot) => state.tasks.listStatus === TASKS_READ.READY;

const selectTaskWorkspaces = (state: AppStateSnapshot) => state.tasks.taskWorkspaces;

const selectWorkspacesFailed = (state: AppStateSnapshot) =>
  state.tasks.workspacesStatus === TASKS_READ.FAILED;

type UseSetupGateResult = {
  readonly gate: SetupGate;
  readonly mayCome: boolean;
};

export function useSetupGate(signedIn: boolean): UseSetupGateResult {
  const [startedHere, setStartedHere] = useState<string>();
  const account = useAppState(selectAccount);
  const accountId = signedIn ? signedInAccountId(account) : undefined;
  const settings = useAppState(selectAppSettingsView);
  const listRead = useAppState(selectListRead) ?? false;
  const taskWorkspaces = useAppState(selectTaskWorkspaces);
  const workspaces = useWorkspaces();

  const workspacesFailed = useAppState(selectWorkspacesFailed) ?? false;

  const modelsWorkspace = useTasksWorkspace()?.id;
  const listed = useTaskListHoldsAnyTask();

  const finished = settings?.setupFinished === true;
  const localPlace = useStoredSetupPlace(accountId);
  const serverPlace = setupPlaceFrom(settings?.setupPlace) !== undefined;

  const started =
    accountId !== undefined &&
    (startedHere === accountId || localPlace !== undefined || serverPlace);

  const fresh =
    accountId !== undefined && listRead && !listed && (taskWorkspaces ?? []).length === 0;

  const invited = setupInvitedOf(workspaces, workspacesFailed);

  const owable = !finished && (fresh || started || invited === true);

  const models = useRead(
    modelsQuery(accountId, modelsWorkspace, owable ? undefined : { rests: true }),
  );

  const agent =
    "value" in models
      ? models.value.models.some((model) => model.credentialMissing !== true)
      : models.standing === HELD_STANDING.NEVER_FAILED
        ? true
        : undefined;

  const reading = {
    id: accountId,
    fresh,
    finished,
    accountRead: settings?.accountRead === true || serverPlace,
    started,
    invited,
    agent,
  };

  const gate = setupGate(reading);
  const mayCome = setupMayCome({ ...reading, fresh: listRead ? fresh : undefined });

  useEffect(() => {
    if (finished && accountId !== undefined && localPlace !== undefined) {
      forgetStoredSetupPlace(accountId);
    }
  }, [finished, accountId, localPlace]);

  useEffect(() => {
    if (gate === SETUP_GATE.OWED && accountId !== undefined) setStartedHere(accountId);
  }, [gate, accountId]);

  return { gate, mayCome };
}
