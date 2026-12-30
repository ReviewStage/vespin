import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { REPOSITORY_CHOICE_WORDS } from "@repo/features/github-repository-choice";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { EmptyState, GLYPH, ListSection, LoadingRow, SegmentedRow } from "@repo/ui-native";

import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useHoldsGitHubToken } from "../../../github/github-repositories.js";
import {
  RepositoryChecklistSection,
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
  const { listing, tokens, saving } = choice;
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

  const tokenShown = access === GITHUB_ACCESS.TOKEN;
  const failed = listing.failed || (tokenShown && tokens.failed);
  const reading = listing.answer === undefined || (tokenShown && !tokens.read);
  const list = choice.lists[access];
  const listed = !(failed || reading) || (tokenShown && tokens.read && list.rows.length > 0);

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
          {failed || reading ? (
            <ListSection>
              {failed ? (
                <EmptyState
                  title={REPOSITORY_CHOICE_WORDS.NOT_READ}
                  symbol={GLYPH.FAILED}
                  readFailed
                  retry={() => {
                    if (listing.failed) listing.retry();

                    if (tokens.failed) tokens.retry();
                  }}
                />
              ) : (
                <LoadingRow words={REPOSITORY_CHOICE_WORDS.READING} />
              )}
            </ListSection>
          ) : null}
          {listed ? (
            <RepositoryChecklistSection
              list={list}
              ownerShown
              query={query}
              refusal={saving.refusal}
              disabled={saving.running}
              onToggle={(names, checked) => choice.toggle(access, names, checked)}
            />
          ) : null}
        </>
      )}
    </RepositoryChoiceScreen>
  );
}
