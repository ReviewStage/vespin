import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { REPOSITORY_CHOICE_WORDS } from "@repo/features/github-repository-choice";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ListSection, SegmentedRow } from "@repo/ui-native";

import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useHoldsGitHubToken } from "../../../github/github-repositories.js";
import {
  RepositoryAccessSections,
  RepositoryChoiceScreen,
  useRepositoryChoice,
} from "../../../github/repository-choice-screen.js";
import { useWorkspaces } from "../../../host/use-app-state.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const WORDS = {
  ACCESS: "How agents reach your repositories",
} as const;

const ACCESS_OPTIONS = [
  { id: GITHUB_ACCESS.APP, label: REPOSITORY_CHOICE_WORDS.APP },
  { id: GITHUB_ACCESS.TOKEN, label: REPOSITORY_CHOICE_WORDS.TOKEN },
] as const;

export default function GitHubRepositoriesScreen() {
  const workspaces = useWorkspaces();
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <RepositoriesPage key={chosen.id} workspace={chosen} />;
}

function RepositoriesPage({ workspace }: { readonly workspace: Workspace }) {
  const choice = useRepositoryChoice(workspace.id);
  const { tokens } = choice;
  const holdsToken = useHoldsGitHubToken();
  const [picked, setPicked] = useState<GitHubAccess | undefined>(undefined);
  const onApp = managesWorkspace(workspace) && activeGitHubAccounts(workspace).length > 0;
  const onToken = holdsToken || tokens.failed || tokens.listed.length > 0;
  const both = onApp && onToken;

  const access = both
    ? (picked ?? GITHUB_ACCESS.APP)
    : onApp
      ? GITHUB_ACCESS.APP
      : GITHUB_ACCESS.TOKEN;

  return (
    <RepositoryChoiceScreen choice={choice}>
      {(query) => (
        <>
          {both ? (
            <ListSection>
              <SegmentedRow
                label={WORDS.ACCESS}
                options={ACCESS_OPTIONS}
                picked={access}
                onPick={(id) =>
                  setPicked(id === GITHUB_ACCESS.TOKEN ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP)
                }
              />
            </ListSection>
          ) : null}
          <RepositoryAccessSections choice={choice} access={access} query={query} />
        </>
      )}
    </RepositoryChoiceScreen>
  );
}
