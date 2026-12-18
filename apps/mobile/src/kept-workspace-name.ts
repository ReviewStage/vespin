import { signedInAccountId } from "@repo/credentials/snapshot";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { useEffect } from "react";
import { Settings } from "react-native";
import { appStateQuery } from "./host/app-state-query.js";

const KEPT_NAME_KEY = "chosenWorkspaceName";

const keptNameSchema = Schema.fromJsonString(
  Schema.Struct({ accountId: Schema.String, name: Schema.String }),
);

type KeptName = typeof keptNameSchema.Type;

const selectWorkspacesListed = (state: AppStateSnapshot): boolean =>
  state.tasks.workspacesStatus === TASKS_READ.READY;

const kept = heldValue<KeptName | undefined>(
  Option.getOrUndefined(Schema.decodeUnknownOption(keptNameSchema)(Settings.get(KEPT_NAME_KEY))),
);

export function forgetKeptWorkspaceName(): void {
  Settings.set({ [KEPT_NAME_KEY]: null });
  kept.set(undefined);
}

export function useKeptWorkspaceName(name: string | undefined): string | undefined {
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const standing = useHeldValue(kept);
  const listed = useQuery({ ...appStateQuery, select: selectWorkspacesListed }).data === true;

  useEffect(() => {
    if (name === undefined || accountId === undefined) return;
    const was = kept.read();

    if (was?.accountId === accountId && was.name === name) return;
    const next = { accountId, name };

    Settings.set({ [KEPT_NAME_KEY]: Schema.encodeSync(keptNameSchema)(next) });
    kept.set(next);
  }, [name, accountId]);

  if (name !== undefined || listed) return name;

  return accountId !== undefined && standing?.accountId === accountId ? standing.name : undefined;
}
