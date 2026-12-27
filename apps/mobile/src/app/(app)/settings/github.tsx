import { githubUserAvatarUrl } from "@repo/features/account-picture";
import { activeGitHubAccounts, githubApprovalLine } from "@repo/features/github-held-elsewhere";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import {
  listedGitHubAccounts,
  REPOSITORY_CHOICE_WORDS,
  tokenRepositoryOwners,
} from "@repo/features/github-repository-choice";
import { countWords, noneYetWords, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ConnectionRow,
  EmptyState,
  footerToneOf,
  GLYPH,
  ListSection,
  LoadingRow,
  MemberRow,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import {
  GITHUB_MARK,
  GITHUB_WORDS,
  HeldElsewhereSections,
  useGitHubConnection,
} from "../../../github/github-connection.js";
import {
  useGitHubListing,
  useHoldsGitHubToken,
  useTokenRepositories,
} from "../../../github/github-repositories.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function GitHubScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <GitHubPage key={chosen.id} workspace={chosen} />;
}

function GitHubPage({ workspace }: { readonly workspace: Workspace }) {
  const { install, opening, refusal } = useGitHubConnection(workspace.id);
  const connected = activeGitHubAccounts(workspace).length > 0;
  const manages = managesWorkspace(workspace);
  const approval = githubApprovalLine(workspace);

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        <ListSection footer={refusal} footerTone={footerToneOf(refusal)}>
          <ConnectionRow
            name={GITHUB_WORDS.NAME}
            mark={GITHUB_MARK}
            lines={approval === undefined ? [] : [{ text: approval }]}
            act={
              manages && !connected
                ? {
                    label: opening ? GITHUB_WORDS.OPENING : GITHUB_WORDS.CONNECT,
                    disabled: opening,
                    onPress: install,
                  }
                : undefined
            }
          />
          {manages && connected ? (
            <PushRow
              label={GITHUB_WORDS.MANAGE}
              detail={opening ? GITHUB_WORDS.OPENING : undefined}
              goes={PUSH_ROW_GOES.OUT}
              onPress={install}
            />
          ) : null}
        </ListSection>
        {connected ? null : <HeldElsewhereSections workspaceId={workspace.id} />}
        <RepositoriesSection workspace={workspace} />
      </SettingsForm>
    </Screen>
  );
}

function RepositoriesSection({ workspace }: { readonly workspace: Workspace }) {
  const router = useRouter();
  const accounts = activeGitHubAccounts(workspace);
  const connected = accounts.length > 0;
  const listing = useGitHubListing(workspace.id);
  const tokens = useTokenRepositories(workspace.id);
  const holdsToken = useHoldsGitHubToken();

  const edits =
    (connected && managesWorkspace(workspace)) ||
    holdsToken ||
    tokens.listed.some((one) => one.removable);

  const listingFailed = connected && listing.failed;
  const failed = listingFailed || tokens.failed;
  const reading = !failed && ((connected && listing.answer === undefined) || !tokens.read);
  const owned = connected || !tokens.read || tokens.listed.length > 0;

  const open = (access: GitHubAccess, login: string) =>
    router.push({ pathname: SETTINGS_ROUTE.GITHUB_ACCOUNT, params: { access, login } });

  return (
    <ListSection
      title={GITHUB_WORDS.REPOSITORIES}
      footer={owned ? undefined : noneYetWords(TERM.REPOSITORY)}
    >
      {connected && listing.answer !== undefined
        ? listedGitHubAccounts(listing.answer, accounts).map(({ key, login, repositories }) => (
            <MemberRow
              key={`${GITHUB_ACCESS.APP}:${key}`}
              name={login}
              line={countWords(repositories.length, TERM.REPOSITORY)}
              picture={githubUserAvatarUrl({ login })}
              onOpen={() => open(GITHUB_ACCESS.APP, login)}
            />
          ))
        : null}
      {tokenRepositoryOwners(tokens.listed).map(({ login, repositories }) => (
        <MemberRow
          key={`${GITHUB_ACCESS.TOKEN}:${login}`}
          name={login}
          line={`${countWords(repositories.length, TERM.REPOSITORY)} · ${REPOSITORY_CHOICE_WORDS.TOKEN}`}
          picture={githubUserAvatarUrl({ login })}
          onOpen={() => open(GITHUB_ACCESS.TOKEN, login)}
        />
      ))}
      {reading ? <LoadingRow words={REPOSITORY_CHOICE_WORDS.READING} /> : null}
      {failed ? (
        <EmptyState
          title={REPOSITORY_CHOICE_WORDS.NOT_READ}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => {
            if (listingFailed) listing.retry();

            if (tokens.failed) tokens.retry();
          }}
        />
      ) : null}
      {edits ? (
        <PushRow
          label={GITHUB_WORDS.EDIT}
          goes={PUSH_ROW_GOES.PAGE}
          onPress={() => router.push(SETTINGS_ROUTE.GITHUB_REPOSITORIES)}
        />
      ) : null}
    </ListSection>
  );
}
