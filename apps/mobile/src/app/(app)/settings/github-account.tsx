import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import {
  GITHUB_ACCESS,
  type GitHubRepositoriesAnswer,
} from "@repo/features/github-repositories-wire";
import {
  listedGitHubAccounts,
  ownedBy,
  REPOSITORY_CHOICE_WORDS,
  removeRepositoryQuestion,
  repositoryNames,
  tokenRepositoryOwners,
} from "@repo/features/github-repository-choice";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  CHOICE_MARK,
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  MenuRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";

import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useGitHubListing, useTokenRepositories } from "../../../github/github-repositories.js";
import { GITHUB_WORDS } from "../../../github/github-words.js";
import {
  RepositoryChecklistSection,
  RepositoryChoiceScreen,
  useRepositoryChoice,
} from "../../../github/repository-choice-screen.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useWorkspaces } from "../../../host/use-app-state.js";
import { useWrite } from "../../../use-write.js";
import { useBackWhenGone } from "../../../workspace-people.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const REMOVE = "Remove";

interface ShownRepository {
  readonly fullName: string;
  readonly removable: boolean;
}

export default function GitHubAccountScreen() {
  const { access, login = "" } = useLocalSearchParams<{ access: string; login: string }>();
  const workspaces = useWorkspaces();
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return access === GITHUB_ACCESS.TOKEN ? (
    <TokenAccountPage key={chosen.id} workspaceId={chosen.id} login={login} />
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
    return <AppAccountChoicePage {...app} />;
  }

  return (
    <AccountPage
      login={app.login}
      read={answer !== undefined}
      failed={failed}
      retry={retry}
      repositories={account?.repositories.map(({ fullName }) => ({ fullName, removable: false }))}
    />
  );
}

function AppAccountChoicePage({ workspace, login }: AppAccount) {
  const choice = useRepositoryChoice(workspace.id);

  return (
    <>
      <Stack.Screen options={{ title: login }} />
      <RepositoryChoiceScreen choice={choice}>
        {(query) => (
          <RepositoryChecklistSection
            list={ownedBy(choice.lists[GITHUB_ACCESS.APP], login)}
            ownerShown={false}
            query={query}
            refusal={choice.saving.refusal}
            disabled={choice.saving.running}
            onToggle={(names, checked) => choice.toggle(GITHUB_ACCESS.APP, names, checked)}
          />
        )}
      </RepositoryChoiceScreen>
    </>
  );
}

function TokenAccountPage({
  workspaceId,
  login,
}: {
  readonly workspaceId: string;
  readonly login: string;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const { listed, read, failed, retry } = useTokenRepositories(workspaceId);
  const owner = tokenRepositoryOwners(listed).find((each) => each.login === login);

  return (
    <AccountPage
      login={login}
      read={read}
      failed={failed}
      retry={retry}
      repositories={owner?.repositories}
      onRemove={(fullName) =>
        void write(() =>
          acts[ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET]({
            workspaceId,
            repositories: [fullName],
            added: false,
          }),
        )
      }
    />
  );
}

function AccountPage({
  login,
  read,
  failed,
  retry,
  repositories,
  onRemove,
}: {
  readonly login: string;
  readonly read: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly repositories: readonly ShownRepository[] | undefined;
  readonly onRemove?: ((fullName: string) => void) | undefined;
}) {
  const [asked, setAsked] = useState<string | undefined>(undefined);
  useBackWhenGone(read && repositories === undefined);
  const question = removeRepositoryQuestion(asked ?? "");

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
              {repositories.map(({ fullName, removable }) => (
                <MenuRow
                  key={fullName}
                  label={repositoryNames(fullName).name}
                  symbol={GLYPH.REPOSITORY}
                  lead={{
                    kind: CHOICE_MARK.REPOSITORY,
                    repository: fullName,
                    picture: undefined,
                  }}
                  acts={
                    removable && onRemove !== undefined
                      ? [
                          {
                            label: REMOVE,
                            symbol: GLYPH.DELETE,
                            destructive: true,
                            onPress: () => setAsked(fullName),
                          },
                        ]
                      : []
                  }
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
      <ConfirmAsk
        title={question.title}
        message={question.body}
        act={question.verb}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          setAsked(undefined);
          onRemove?.(asked);
        }}
      />
    </>
  );
}
