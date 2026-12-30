import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
} from "@repo/features/github-repositories-wire";
import {
  listedGitHubAccounts,
  REPOSITORY_CHOICE_WORDS,
  repositoryNames,
} from "@repo/features/github-repository-choice";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  CHOICE_MARK,
  EmptyState,
  GLYPH,
  ListSection,
  MenuRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";

import { Stack, useLocalSearchParams } from "expo-router";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useGitHubListing } from "../../../github/github-repositories.js";
import { GITHUB_WORDS } from "../../../github/github-words.js";
import {
  RepositoryAccessSections,
  RepositoryChoiceScreen,
  useRepositoryChoice,
} from "../../../github/repository-choice-screen.js";
import { useWorkspaces } from "../../../host/use-app-state.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function GitHubAccountScreen() {
  const { access, login = "" } = useLocalSearchParams<{ access: string; login: string }>();
  const workspaces = useWorkspaces();
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return access === GITHUB_ACCESS.TOKEN ? (
    <AccountChoicePage
      key={chosen.id}
      workspaceId={chosen.id}
      access={GITHUB_ACCESS.TOKEN}
      login={login}
    />
  ) : (
    <AppAccountPage key={chosen.id} workspace={chosen} login={login} />
  );
}

interface AppAccount {
  readonly workspace: Workspace;
  readonly login: string;
}

function appAccountOf(
  answer: GitHubRepositoriesAnswer | undefined,
  { workspace, login }: AppAccount,
) {
  return answer === undefined
    ? undefined
    : listedGitHubAccounts(answer, activeGitHubAccounts(workspace)).find(
        (each) => each.login === login,
      );
}

function AppAccountPage(app: AppAccount) {
  const { answer, failed, retry } = useGitHubListing(app.workspace.id);
  const account = appAccountOf(answer, app);

  if (account !== undefined && managesWorkspace(app.workspace)) {
    return (
      <AccountChoicePage
        workspaceId={app.workspace.id}
        access={GITHUB_ACCESS.APP}
        login={app.login}
      />
    );
  }

  return (
    <AccountPage
      login={app.login}
      read={answer !== undefined}
      failed={failed}
      retry={retry}
      repositories={account?.repositories}
    />
  );
}

function AccountChoicePage({
  workspaceId,
  access,
  login,
}: {
  readonly workspaceId: string;
  readonly access: GitHubAccess;
  readonly login: string;
}) {
  const choice = useRepositoryChoice(workspaceId);

  return (
    <>
      <Stack.Screen options={{ title: login }} />
      <RepositoryChoiceScreen choice={choice}>
        {(query) => (
          <RepositoryAccessSections choice={choice} access={access} login={login} query={query} />
        )}
      </RepositoryChoiceScreen>
    </>
  );
}

function AccountPage({
  login,
  read,
  failed,
  retry,
  repositories,
}: {
  readonly login: string;
  readonly read: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly repositories: readonly GitHubRepository[] | undefined;
}) {
  useBackWhenGone(read && repositories === undefined);

  return (
    <>
      <Stack.Screen options={{ title: login }} />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {repositories !== undefined ? (
          <SettingsForm>
            <ListSection
              title={GITHUB_WORDS.REPOSITORIES}
              count={repositories.length}
              footer={repositories.length === 0 ? REPOSITORY_CHOICE_WORDS.NONE : undefined}
            >
              {repositories.map(({ fullName }) => (
                <MenuRow
                  key={fullName}
                  label={repositoryNames(fullName).name}
                  symbol={GLYPH.REPOSITORY}
                  lead={{
                    kind: CHOICE_MARK.REPOSITORY,
                    repository: fullName,
                    picture: undefined,
                  }}
                  acts={[]}
                />
              ))}
            </ListSection>
          </SettingsForm>
        ) : failed ? (
          <EmptyState
            title={REPOSITORY_CHOICE_WORDS.NOT_READ}
            symbol={GLYPH.FAILED}
            readFailed
            retry={retry}
          />
        ) : read ? null : (
          <EmptyState title={REPOSITORY_CHOICE_WORDS.READING} symbol={GLYPH.REPOSITORY} loading />
        )}
      </Screen>
    </>
  );
}
