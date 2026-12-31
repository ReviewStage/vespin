import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { RepositoriesPage } from "../../../github/repository-choice-screen.js";
import { useWorkspaces } from "../../../host/use-app-state.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function GitHubRepositoriesScreen() {
  const workspaces = useWorkspaces();
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <RepositoriesPage key={chosen.id} workspace={chosen} />;
}
