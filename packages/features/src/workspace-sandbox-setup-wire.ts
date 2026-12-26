import {
  RUN_ACTION_AVAILABILITY,
  type RunActionAvailability,
  type RunActionPlace,
} from "@repo/wire/workspace-sandbox-setup";

export {
  CLOUD_SETUP_SCRIPT,
  type CloudSetupScript,
  type CloudSetupScriptRun,
  REPOSITORY_SCRIPT_KIND,
  type RepositoryRunActions,
  type RepositoryScriptKind,
  RUN_ACTION_AVAILABILITY,
  RUN_ACTION_PLACE,
  type RunAction,
  type RunActionAvailability,
  type RunActionPlace,
  type RunActionPut,
  SETUP_SCRIPT_TARGET,
  type SetupScriptTarget,
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  type WorkspaceRunActionEdit,
  type WorkspaceRunActionEditAnswer,
  type WorkspaceSandboxSetupAnswer,
  workspaceInstallScriptPutRequestSchema,
  workspaceRepositorySetupPutRequestSchema,
  workspaceRunActionEditRequestSchema,
  workspaceRunActionsPutRequestSchema,
  workspaceSandboxSetupAnswerSchema,
} from "@repo/wire/workspace-sandbox-setup";

export function runActionAvailability(action: {
  readonly availableIn?: RunActionAvailability | undefined;
}): RunActionAvailability {
  return action.availableIn ?? RUN_ACTION_AVAILABILITY.BOTH;
}

export function runActionRunsIn(
  action: { readonly availableIn?: RunActionAvailability | undefined },
  place: RunActionPlace,
): boolean {
  const availability = runActionAvailability(action);

  return availability === RUN_ACTION_AVAILABILITY.BOTH || availability === place;
}

export function runActionsIn<
  Action extends { readonly availableIn?: RunActionAvailability | undefined },
>(actions: readonly Action[], place: RunActionPlace): Action[] {
  return actions.filter((action) => runActionRunsIn(action, place));
}
