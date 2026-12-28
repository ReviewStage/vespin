import {
  SETUP_GATE,
  type SetupGate,
  setupGate,
  setupInvitedOf,
  setupPlaceFrom,
  setupPlacesJson,
} from "@repo/settings";
import { Schema } from "effect";
import { useState } from "react";
import { useListsTask, welcomed } from "../desktop/desktop-welcome.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import {
  selectAppSettingsView,
  selectWorkspacesFailed,
  useAppStateSlice,
} from "../use-app-state.js";
import { keptKey, useKept } from "../use-kept.js";

export const SETUP_FINISHED = keptKey(
  "app.setupFinished",
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

export const SETUP_PLACES = keptKey("app.setupPlace", setupPlacesJson);

export function useSetupGate(
  tasks: TasksControl,
  accountId: string | undefined,
  finishedHere: boolean,
): SetupGate {
  const [finishedOnDevice] = useKept(SETUP_FINISHED, []);
  const [placesOnDevice] = useKept(SETUP_PLACES, {});
  const [startedHere, setStartedHere] = useState<string>();
  const settings = useAppStateSlice(selectAppSettingsView);
  const localPlace = accountId === undefined ? undefined : placesOnDevice[accountId];

  const workspacesFailed = useAppStateSlice(selectWorkspacesFailed) === true;

  const finishedOnAccount = settings?.setupFinished === true;

  const finished =
    finishedHere ||
    finishedOnAccount ||
    (accountId !== undefined && finishedOnDevice.includes(accountId));

  const { models, modelsFailed } = tasks.newTask;
  const listed = useListsTask(undefined);
  const fresh = tasks.listRead ? welcomed(tasks, listed) : tasks.listFailed ? false : undefined;

  const read =
    models !== undefined
      ? models.some((model) => model.credentialMissing !== true)
      : modelsFailed
        ? true
        : undefined;

  const [settled, setSettled] = useState<{ readonly accountId: string; readonly agent: boolean }>();

  if (
    accountId !== undefined &&
    read !== undefined &&
    (settled?.accountId !== accountId || settled.agent !== read)
  ) {
    setSettled({ accountId, agent: read });
  }

  const agent =
    read ?? (settled !== undefined && settled.accountId === accountId ? settled.agent : undefined);

  const gate = setupGate({
    id: accountId,
    fresh,
    finished,
    accountRead: settings?.accountRead === true,
    started:
      accountId !== undefined &&
      (startedHere === accountId ||
        localPlace !== undefined ||
        setupPlaceFrom(settings?.setupPlace) !== undefined),
    invited: setupInvitedOf(tasks.newTask.workspaces, workspacesFailed),
    agent,
  });

  if (gate === SETUP_GATE.OWED && accountId !== undefined && startedHere !== accountId) {
    setStartedHere(accountId);
  }

  return gate;
}
