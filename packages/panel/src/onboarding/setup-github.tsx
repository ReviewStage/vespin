import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { noMatchWords, readFailedWords, readingWords, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import {
  Badge,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_DENSITY,
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceBar,
  ChoiceList,
  type ChoiceOption,
  ErrorLine,
  GAP,
  MARK_PROVIDER,
  PROVIDER_BUTTON_SIZE,
  ProviderButton,
  RepositoryPicture,
  SCROLL_SIZE,
  ScrollArea,
  SearchField,
  SettingsLine,
  SettingsSection,
  Stack,
  WaitingLine,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { githubTokenQuery, repositoryListsQuery } from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import { replayMaskedError } from "../settings/marks.js";
import {
  type TokenRepositories,
  useTokenRepositories,
} from "../settings/workspace-token-repositories.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

/**
 * setup-github.tsx -- setup's GitHub step: the repositories agents reach, picked on two tabs, the GitHub App's and the member's own token's.
 *
 * The App's tab is one trip to GitHub, which also links the member's GitHub
 * (the service keeps the install's user token), then waits for the install
 * to land; once the App is installed it lists every repository it reaches,
 * each checked where the workspace reaches it, and unchecking one stops the
 * workspace's agents reaching it through the App; an App installed on none
 * offers its install again. The token's tab is the
 * classic token made on GitHub's own page and pasted here, in the steps an
 * agent key's paste takes (`GitHubTokenPaste`), then every repository it may
 * push to, each checked where the workspace reaches it on a token. Each tab
 * lists its own source alone, so a repository both reach is the App's, since
 * the App wins, and counts the repositories checked on it.
 *
 * A check is the act itself, with no confirm: the host draws it at once on
 * the list each tab reads (the App's over `LIVE_READ.REPOSITORY_LISTS`, the
 * token's over `LIVE_READ.TOKEN_REPOSITORIES`) and takes it back where the
 * service refuses, whose words stand under the list. The step is done once
 * a repository is checked on either tab. The workspace's repositories are
 * read again whenever the window is focused, so an install finished in the
 * browser lands on its own.
 */

/** The step's words: labels and facts alone. */
const WORDS = {
  TABS: "How agents reach your repositories",
  APP: "GitHub App",
  TOKEN: "Token",
  INSTALL: "Install on GitHub",
  OPENING: "Opening GitHub",
  WAITING: "Waiting for GitHub",
  OPEN_AGAIN: "Open GitHub again",
  LIST: "Repositories agents reach",
  SEARCH: "Search repositories",
  PRIVATE: "Private",
  NOT_YOURS: "Added by a teammate",
  NONE: "No repositories",
  NO_MATCH: noMatchWords(TERM.REPOSITORY),
  READING: readingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords("the repositories"),
} as const;

/** One repository a tab's checklist lists: its whole name, whether it is private where that is known, and why it cannot be pressed, if it cannot. */
interface ListedRepository {
  readonly fullName: string;
  readonly private?: boolean | undefined;
  readonly disabled?: string | undefined;
}

/** A tab's repositories, with which are checked, or why there are none to list yet. */
interface Checklist {
  readonly rows: readonly ListedRepository[];
  readonly checked: readonly string[];
  /** What stands in the list's place while it has no rows: still read, refused, or read and empty. */
  readonly empty: string;
}

/** The repositories the App reaches, checked or not; a row naming no access is the App's, from a service older than tokens. */
function appRepositories(
  listing: GitHubRepositoriesAnswer | undefined,
): readonly GitHubRepository[] {
  return listing?.repositories.filter(({ access }) => access !== GITHUB_ACCESS.TOKEN) ?? [];
}

/** The repositories the App reaches, each checked unless the workspace unchecked it. */
function appChecklist(listing: UseQueryResult<GitHubRepositoriesAnswer>): Checklist {
  const repositories = appRepositories(listing.data);

  return {
    rows: repositories.map((one) => ({ fullName: one.fullName, private: one.private })),
    checked: repositories.filter((one) => one.checked !== false).map((one) => one.fullName),
    empty: WORDS.NONE,
  };
}

/** The workspace's token repositories the App does not reach, which the token's tab lists checked. */
function tokenListed(
  listed: readonly WorkspaceTokenRepository[],
  onApp: ReadonlySet<string>,
): readonly WorkspaceTokenRepository[] {
  return listed.filter((one) => !onApp.has(one.fullName.toLowerCase()));
}

/**
 * Every repository the token's tab lists: those the listing names as the
 * token's or as addable, most recently updated first, so a row stays where
 * it stood as it is checked and the listing read again, then any the
 * workspace reaches on a token that the listing does not name yet. Each is
 * checked by the host's own token list (`TokenRepositories.listed`), so a
 * check never waits on the listing; one a teammate added stands disabled.
 */
function tokenChecklist(
  listing: UseQueryResult<GitHubRepositoriesAnswer>,
  tokens: TokenRepositories,
  onApp: ReadonlySet<string>,
): Checklist {
  const listed = tokenListed(tokens.listed, onApp);
  const held = new Map(listed.map((one) => [one.fullName.toLowerCase(), one]));
  const byName = new Map<string, GitHubRepository>();
  const { repositories = [], addable } = listing.data ?? {};
  // A service older than `addable` lists the token's repositories among the App's.
  const onToken = repositories.filter((one) => one.access === GITHUB_ACCESS.TOKEN);

  for (const one of [...onToken, ...(addable ?? [])]) {
    const key = one.fullName.toLowerCase();

    if (!onApp.has(key)) byName.set(key, one);
  }

  const offered = [...byName.values()].sort((one, other) => other.updatedAt - one.updatedAt);
  const unnamed = listed.filter((one) => !byName.has(one.fullName.toLowerCase()));

  const rows = [...offered, ...unnamed].map((one): ListedRepository => {
    const mine = held.get(one.fullName.toLowerCase())?.removable !== false;

    return {
      fullName: one.fullName,
      private: "private" in one ? one.private : undefined,
      disabled: mine ? undefined : WORDS.NOT_YOURS,
    };
  });

  const empty =
    listing.data !== undefined ? WORDS.NONE : listing.isError ? WORDS.NOT_READ : WORDS.READING;

  return { rows, checked: listed.map((one) => one.fullName), empty };
}

/** A tab's count of the repositories checked on it, none where it is zero. */
function countOf(checked: number): string | undefined {
  return checked === 0 ? undefined : String(checked);
}

/** The member's own GitHub token as the host holds it, or none where it is unread, refused, or not saved. */
function useHeldToken(): boolean {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const held = useQuery(githubTokenQuery(accountId));

  // Note that a token read that failed is taken for none, so the tab offers a paste rather than waiting.
  return !held.isError && held.data?.token != null;
}

/** Whether the member may change what the App reaches: the workspace's owners and admins, or anyone where the workspace is not listed yet, whom the service still refuses. */
function useManages(workspaceId: string): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace === undefined || managesWorkspace(workspace);
}

/** A list's refusal, the press that may clear it, and the way it is said. */
interface LatestRefusal {
  readonly refusal: string | undefined;
  readonly press: (fullName: string) => () => boolean;
  readonly refused: (words: string | undefined) => void;
}

/**
 * A refusal said under a list, held only for each row's latest press, so a
 * late answer to an earlier press neither clears a later refusal nor says
 * its own. `press` answers whether the press is still its row's latest.
 */
function useLatestRefusal(): LatestRefusal {
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const presses = useRef(new Map<string, number>());

  const press = (fullName: string) => {
    const key = fullName.toLowerCase();
    const at = (presses.current.get(key) ?? 0) + 1;
    presses.current.set(key, at);
    setRefusal(undefined);

    return () => presses.current.get(key) === at;
  };

  return { refusal, press, refused: setRefusal };
}

/** The owner's name of `owner/name`, and the name past it. */
function namesOf(fullName: string) {
  const slash = fullName.indexOf("/");

  return { owner: fullName.slice(0, slash), name: fullName.slice(slash + 1) };
}

/**
 * A tab's repositories as one bordered list of one-line rows under a search,
 * each the owner's picture, the name, the owner muted after it, and Private
 * where it is, checked as `checked` says. A press hands `onToggle` the
 * repository and whether it is now checked; a read-only list takes none.
 */
function RepositoryChecklist({
  list,
  readOnly = false,
  refusal,
  onToggle,
}: {
  list: Checklist;
  readOnly?: boolean;
  refusal: string | undefined;
  onToggle: (fullName: string, checked: boolean) => void;
}): React.JSX.Element {
  const pictures = useRepositoryPictures();
  const [query, setQuery] = useState("");
  const sought = query.trim().toLowerCase();
  const shown = list.rows.filter((one) => one.fullName.toLowerCase().includes(sought));

  const options: readonly ChoiceOption<string>[] = shown.map((one) => {
    const { owner, name } = namesOf(one.fullName);

    return {
      value: one.fullName,
      label: name,
      mark: <RepositoryPicture repository={one.fullName} pictures={pictures} />,
      state: <ReplayMask>{owner}</ReplayMask>,
      after: one.private === true ? <Badge>{WORDS.PRIVATE}</Badge> : undefined,
      detail: one.disabled,
      disabled: one.disabled !== undefined,
      replayMasked: true,
    };
  });

  const change = (next: readonly string[]) => {
    const checked = next.find((one) => !list.checked.includes(one));
    const unchecked = list.checked.find((one) => !next.includes(one));

    if (checked !== undefined) onToggle(checked, true);
    else if (unchecked !== undefined) onToggle(unchecked, false);
  };

  const empty = list.rows.length === 0 ? list.empty : WORDS.NO_MATCH;

  return (
    <Stack gap={GAP.CONTROL}>
      <SearchField
        label={WORDS.SEARCH}
        placeholder={WORDS.SEARCH}
        value={query}
        onChange={setQuery}
      />
      <SettingsSection>
        {options.length === 0 ? (
          <SettingsLine>{empty}</SettingsLine>
        ) : (
          <ScrollArea size={SCROLL_SIZE.ROWS}>
            <ChoiceList
              legend={WORDS.LIST}
              options={options}
              value={list.checked}
              select={CHOICE_SELECT.MANY}
              look={CHOICE_LOOK.ROWS}
              density={CHOICE_DENSITY.COMPACT}
              readOnly={readOnly}
              onChange={change}
            />
          </ScrollArea>
        )}
      </SettingsSection>
      <ErrorLine
        error={replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
      />
    </Stack>
  );
}

/** The App's tab before it is installed: one press sends the browser to GitHub's install page, then waits for the install to land. */
function AppInstall({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const connectGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_CONNECT));
  // Note that the wait stands from GitHub's page first opening, through any press of Open GitHub again.
  const [opened, setOpened] = useState(false);
  const refusal = connectGitHub.error?.message;

  const install = () => {
    void connectGitHub.mutateAsync({ workspaceId }).then(
      () => setOpened(true),
      () => undefined,
    );
  };

  const error = (
    <ErrorLine error={replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))} />
  );

  // Open GitHub again is quiet, since GitHub's page is likely still open.
  if (opened) {
    return (
      <Stack gap={GAP.CONTROL}>
        <WaitingLine>{WORDS.WAITING}</WaitingLine>
        <span className="flex">
          <Button
            variant={BUTTON_VARIANT.QUIET}
            busy={connectGitHub.isPending}
            busyLabel={WORDS.OPENING}
            onClick={install}
          >
            {WORDS.OPEN_AGAIN}
          </Button>
        </span>
        {error}
      </Stack>
    );
  }

  return (
    <Stack gap={GAP.CONTROL}>
      <ProviderButton
        provider={MARK_PROVIDER.GITHUB}
        name="GitHub"
        words={WORDS.INSTALL}
        size={PROVIDER_BUTTON_SIZE.GATE}
        primary
        busy={connectGitHub.isPending}
        busyLabel={WORDS.OPENING}
        onPress={install}
      />
      {error}
    </Stack>
  );
}

/** The App's tab once it is installed: every repository it reaches, checked where the workspace reaches it, for its owners and admins to change. */
function AppRepositories({
  workspaceId,
  list,
}: {
  workspaceId: string;
  list: Checklist;
}): React.JSX.Element {
  const { mutateAsync: setAppRepository } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_APP_REPOSITORY_SET),
  );

  const manages = useManages(workspaceId);
  const { refusal, press, refused } = useLatestRefusal();

  const toggle = (repository: string, checked: boolean) => {
    const latest = press(repository);
    setAppRepository({ workspaceId, repository, checked }).catch((failed: Error) => {
      if (latest()) refused(failed.message);
    });
  };

  return (
    <RepositoryChecklist list={list} readOnly={!manages} refusal={refusal} onToggle={toggle} />
  );
}

/** The token's tab: the paste while the member holds no token, then every repository it may push to, checked where the workspace reaches it on a token. */
function TokenRepositoriesTab({
  tokens,
  list,
}: {
  tokens: TokenRepositories;
  list: Checklist;
}): React.JSX.Element {
  const save = useGitHubTokenSave();
  const held = useHeldToken();
  const { refusal, press, refused } = useLatestRefusal();

  if (!held) return <GitHubTokenPaste onSave={save} />;

  const toggle = (repository: string, checked: boolean) => {
    const latest = press(repository);
    void tokens.change(repository, checked).then((words) => {
      if (latest()) refused(words);
    });
  };

  return <RepositoryChecklist list={list} refusal={refusal} onToggle={toggle} />;
}

/**
 * Setup's GitHub step for `workspaceId`; `onReached` hears whether a
 * repository is checked on either tab. Note that the host holds the
 * workspace's repositories and its token repositories while the step
 * stands, and asks again as the window comes back from the install in the
 * browser, so the step reads none of its own. The App's tab opens first,
 * but where the workspace reaches repositories on a token alone, as after
 * Back, the token's does.
 */
export function GitHubSetup({
  workspaceId,
  onReached,
}: {
  workspaceId: string;
  onReached: (reached: boolean) => void;
}): React.JSX.Element {
  const listing = useQuery(repositoryListsQuery(workspaceId));
  const tokens = useTokenRepositories(workspaceId);
  const [chosen, setChosen] = useState<GitHubAccess | undefined>(undefined);
  const app = appChecklist(listing);
  const onApp = new Set(app.rows.map((one) => one.fullName.toLowerCase()));
  const token = tokenChecklist(listing, tokens, onApp);
  const reached = app.checked.length + token.checked.length > 0;
  useEffect(() => onReached(reached), [reached, onReached]);
  // Note that an App installed on no repositories offers its install again, since GitHub's page is where the App is given one.
  const installed = listing.data?.installed === true && app.rows.length > 0;
  const onTokenAlone = !installed && token.checked.length > 0;
  const tab = chosen ?? (onTokenAlone ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP);

  return (
    <Stack gap={GAP.FIELD}>
      <ChoiceBar<GitHubAccess>
        label={WORDS.TABS}
        items={[
          { value: GITHUB_ACCESS.APP, label: WORDS.APP, count: countOf(app.checked.length) },
          { value: GITHUB_ACCESS.TOKEN, label: WORDS.TOKEN, count: countOf(token.checked.length) },
        ]}
        value={tab}
        onChange={setChosen}
        look={CHOICE_BAR_LOOK.SEGMENTED}
        stretch
      />
      {tab === GITHUB_ACCESS.TOKEN ? (
        <TokenRepositoriesTab tokens={tokens} list={token} />
      ) : installed ? (
        <AppRepositories workspaceId={workspaceId} list={app} />
      ) : (
        <AppInstall workspaceId={workspaceId} />
      )}
    </Stack>
  );
}
