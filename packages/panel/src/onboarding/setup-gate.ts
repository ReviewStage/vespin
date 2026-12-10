import {
  SETUP_GATE,
  type SetupGate,
  setupGate,
  setupInvitedOf,
  setupPlaceFrom,
} from "@repo/settings";
import { Schema } from "effect";
import { useEffect, useState } from "react";
import { useListsTask, welcomed } from "../desktop/desktop-welcome.js";
import { prefetchSetupSteps } from "../desktop/pages-on-demand.js";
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

const SETUP_NOT_OWED = keptKey(
  "app.setupNotOwed",
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

function useSetupLoadedAhead(
  gate: SetupGate,
  accountId: string | undefined,
  settledNone: boolean,
): void {
  const [notOwedOnDevice, , keepNotOwed] = useKept(SETUP_NOT_OWED, []);
  const knownNotOwed = accountId !== undefined && notOwedOnDevice.includes(accountId);

  useEffect(() => {
    if (gate === SETUP_GATE.WAIT && accountId !== undefined && !knownNotOwed) prefetchSetupSteps();
  }, [gate, accountId, knownNotOwed]);

  useEffect(() => {
    if (!settledNone || accountId === undefined || knownNotOwed) return;
    keepNotOwed((kept) => [...kept, accountId]);
  }, [settledNone, accountId, knownNotOwed, keepNotOwed]);
}

export function useSetupGate(
  tasks: TasksControl,
  accountId: string | undefined,
  finishedHere: boolean,
): SetupGate {
  const [finishedOnDevice] = useKept(SETUP_FINISHED, []);
  const [startedHere, setStartedHere] = useState<string>();
  const settings = useAppStateSlice(selectAppSettingsView);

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
  useEffect(() => {
    if (accountId !== undefined && read !== undefined) setSettled({ accountId, agent: read });
  }, [accountId, read]);

  const agent =
    read ?? (settled !== undefined && settled.accountId === accountId ? settled.agent : undefined);

  const gate = setupGate({
    id: accountId,
    fresh,
    finished,
    accountRead: settings?.accountRead === true,
    started:
      accountId !== undefined &&
      (startedHere === accountId || setupPlaceFrom(settings?.setupPlace) !== undefined),
    invited: setupInvitedOf(tasks.newTask.workspaces, workspacesFailed),
    agent,
  });

  useEffect(() => {
    if (gate === SETUP_GATE.OWED && accountId !== undefined) setStartedHere(accountId);
  }, [gate, accountId]);

  useSetupLoadedAhead(
    gate,
    accountId,
    gate === SETUP_GATE.NONE &&
      settings?.accountRead === true &&
      fresh !== undefined &&
      agent !== undefined,
  );

  return gate;
}
