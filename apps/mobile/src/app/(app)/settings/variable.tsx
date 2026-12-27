import {
  CONFIG_VARIABLE_WORDS,
  SECRET_VARIABLE_WORDS,
} from "@repo/features/cloud-environment-words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { VariableScreen } from "../../../screens/variable-screen.js";
import { useWorkspaceVariables, useWorkspaceVariableWrites } from "../../../workspace-variables.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const WORDS = {
  secretDetail: SECRET_VARIABLE_WORDS.DETAIL,
  configDetail: CONFIG_VARIABLE_WORDS.DETAIL,
  sealBody: SECRET_VARIABLE_WORDS.SEAL_BODY,
} as const;

export default function WorkspaceVariableRoute() {
  const { name } = useLocalSearchParams<{ name?: string }>();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <WorkspaceVariable key={chosen.id} workspace={chosen} name={name} />;
}

function WorkspaceVariable({
  workspace,
  name,
}: {
  readonly workspace: Workspace;
  readonly name: string | undefined;
}) {
  const { read } = useWorkspaceVariables(workspace.id);
  const writes = useWorkspaceVariableWrites(workspace.id);

  return (
    <VariableScreen
      read={read}
      name={name}
      manages={managesWorkspace(workspace)}
      words={WORDS}
      writes={writes}
    />
  );
}
