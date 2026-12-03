import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  andList,
  noMatchWords,
  orList,
  readFailedWords,
  readingWords,
  TERM,
} from "@repo/features/words";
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
  NoticeCard,
  ProviderButton,
  ProviderMark,
  RepositoryPicture,
  SCROLL_SIZE,
  ScrollArea,
  SearchField,
  SettingsLine,
  SettingsSection,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  WaitingLine,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import {
  type Mutation,
  type UseQueryResult,
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ActVariables } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import {
  githubTokenQuery,
  repositoryListsQuery,
  tokenRepositoriesRetryMutation,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import {
  type GitHubHeldElsewhere,
  githubHeldElsewhere,
} from "../settings/github-held-elsewhere.js";
import { replayMaskedError } from "../settings/marks.js";
import {
  TOKEN_REPOSITORIES_READ,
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
 * lists its own source alone, so a repository the App reaches is the App's
 * alone, since the App wins, and counts the repositories checked on it; one
 * unchecked on the App's tab that the token still reaches stands on both,
 * unchecked on the App's and checked on the token's, so the token's reach
 * stays in sight and may be taken back.
 *
 * A check is the act itself, with no confirm: the host draws it at once on
 * the list each tab reads (the App's over `LIVE_READ.REPOSITORY_LISTS`, the
 * token's over `LIVE_READ.TOKEN_REPOSITORIES`) and takes it back where the
 * service refuses, whose words stand under the list. The step is done once
 * a repository is checked on either tab. The workspace's repositories are
 * read again whenever the window is focused, so an install finished in the
 * browser lands on its own.
 *
 * Note that a GitHub account connects to one workspace alone, so where
 * another of the account's workspaces already holds one, GitHub shows it as
 * installed and never sends the browser back for this one. The install
 * names those workspaces and their accounts before the press, and the wait
 * says what to do where GitHub does not come back.
 */

/** The step's words: labels and facts alone. */
const WORDS = {
  TABS: "How agents reach your repositories",
  APP: "GitHub App",
  TOKEN: "Personal access token",
  INSTALL: "Install on GitHub",
  OPENING: "Opening GitHub",
  WAITING: "Waiting for GitHub",
  OPEN_AGAIN: "Open GitHub again",
  /** Another workspace's GitHub accounts, said as "acme-org is already connected to Acme". */
  HELD: { ONE: " is already connected to ", MANY: " are already connected to " },
  /** Around the workspace's name: "… To work in its repositories, use Acme." */
  HELD_LINE: {
    LEAD: "A GitHub account can be connected to only one workspace. To work in its repositories, use ",
    TAIL: ".",
  },
  /** The wait's hint, around the workspaces it names, or "another workspace" where the window knows none. */
  STUCK: {
    LEAD: "Don't see your account? If GitHub shows it as already installed, it's connected to ",
    ANOTHER: "another workspace",
    TAIL: ". Choose another account or organization on GitHub.",
  },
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

/**
 * The App's checklist: the repositories the workspace reaches through it,
 * checked, and those a member unchecked, which the listing keeps apart
 * (`unchecked`), most recently updated first, so a row stays where it stood
 * as a check moves it from one list to the other. A row naming no access is
 * the App's, from a service older than tokens. Note that an unchecked App
 * repository the member's token also reaches is listed as the token's too,
 * which the token's tab draws, since the App reaches it no longer.
 */
function appChecklist(listing: UseQueryResult<GitHubRepositoriesAnswer>): Checklist {
  const reached = (listing.data?.repositories ?? []).filter(
    ({ access }) => access !== GITHUB_ACCESS.TOKEN,
  );

  const unchecked = listing.data?.unchecked ?? [];
  const off = new Set(unchecked.map((one) => one.fullName.toLowerCase()));
  const byName = new Map<string, GitHubRepository>();

  for (const one of [...reached, ...unchecked]) byName.set(one.fullName.toLowerCase(), one);

  const repositories = [...byName.values()].sort(
    (one, other) =>
      other.updatedAt - one.updatedAt ||
      one.fullName.localeCompare(other.fullName, undefined, { sensitivity: "base" }),
  );

  return {
    rows: repositories.map((one) => ({ fullName: one.fullName, private: one.private })),
    checked: repositories.flatMap((one) =>
      off.has(one.fullName.toLowerCase()) ? [] : [one.fullName],
    ),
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

  // Note that a token read that failed is taken for none, so the tab offers a paste rather than waiting, and one drawn while GitHub checks it is not held yet, so the paste stays to say why one is refused.
  const token = held.data?.token;

  return !held.isError && token != null && token.sending !== true;
}

/** Whether the member may change what the App reaches: the workspace's owners and admins, or anyone where the workspace is not listed yet, whom the service still refuses. */
function useManages(workspaceId: string): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace === undefined || managesWorkspace(workspace);
}

/** The acts a tab's check is sent by: the App's, or the member's token's. */
type CheckKind =
  | typeof ACT_KIND.WORKSPACE_APP_REPOSITORY_SET
  | typeof ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET;

/** A check as it was sent, the App's naming `checked` and the token's `added`. */
type CheckSent = ActVariables<CheckKind>;

/** One repository's latest check as the window's mutations hold it: whether it checks, waits on the service, or was refused, and why. */
interface CheckStanding {
  /** The repository, keyed as no case spells the name. */
  readonly key: string;
  readonly checked: boolean;
  readonly pending: boolean;
  readonly refusal: string | undefined;
}

/** A tab's checks as the service answers them: the latest refusal still standing, and the repositories checked that it has not taken yet. */
interface Checks {
  readonly refusal: string | undefined;
  /** Keyed as no case spells the name. */
  readonly unconfirmed: ReadonlySet<string>;
  /** Whether any of the tab's checks, either way, still waits on the service. */
  readonly settling: boolean;
}

/** A check sent for `workspaceId`, as the window's mutations hold it; none for another workspace's. */
function standingOf(
  mutation: Mutation<unknown, Error, CheckSent>,
  workspaceId: string,
): CheckStanding | undefined {
  const { variables, status, error } = mutation.state;

  if (variables === undefined || variables.workspaceId !== workspaceId) return undefined;

  return {
    key: variables.repository.toLowerCase(),
    checked: "checked" in variables ? variables.checked : variables.added,
    pending: status === "pending",
    refusal: status === "error" ? error?.message : undefined,
  };
}

/**
 * A tab's checks, read from the window's mutations rather than held by the
 * step, so a check still out and a refusal still stand where Back drew the
 * step again meanwhile. Each repository answers for its latest check alone,
 * so a refusal stands until that repository is pressed again, whatever
 * another's answer says, and the latest refusal standing is the one said.
 * Note that a check stands unconfirmed until the service takes it, though
 * the host draws it at once, because Continue must not let setup on over a
 * repository the service may yet refuse.
 */
function useChecks(kind: CheckKind, workspaceId: string): Checks {
  const sent = useMutationState<CheckStanding | undefined, Mutation<unknown, Error, CheckSent>>({
    filters: { mutationKey: [kind] },
    select: (mutation) => standingOf(mutation, workspaceId),
  });

  // Note that the window's mutations stand in the order they were sent, so the last of each repository's is its latest.
  const latest = new Map<string, CheckStanding>();

  for (const one of sent) {
    if (one === undefined) continue;
    latest.delete(one.key);
    latest.set(one.key, one);
  }

  const standing = [...latest.values()];
  const refused = standing.filter((one) => one.refusal !== undefined);

  return {
    refusal: refused.at(-1)?.refusal,
    unconfirmed: new Set(standing.flatMap((one) => (one.pending && one.checked ? [one.key] : []))),
    settling: standing.some((one) => one.pending),
  };
}

/** The repositories of `checked` the service has taken. */
function confirmedOf(checked: readonly string[], checks: Checks): number {
  return checked.filter((one) => !checks.unconfirmed.has(one.toLowerCase())).length;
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

/** The account's other workspaces that hold a GitHub account, which GitHub will not install on again for `workspaceId`. */
function useHeldElsewhere(workspaceId: string): readonly GitHubHeldElsewhere[] {
  return githubHeldElsewhere(useAppStateSlice(selectWorkspaces) ?? [], workspaceId);
}

/** One workspace that holds GitHub accounts, said before the install: which accounts, and that they are reached by working there. */
function HeldElsewhereNotice({ held }: { held: GitHubHeldElsewhere }): React.JSX.Element {
  return (
    <NoticeCard
      glyph={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
      title={
        <>
          <ReplayMask>{andList(held.logins)}</ReplayMask>
          {held.logins.length === 1 ? WORDS.HELD.ONE : WORDS.HELD.MANY}
          <ReplayMask>{held.name}</ReplayMask>
        </>
      }
      line={
        <>
          {WORDS.HELD_LINE.LEAD}
          <ReplayMask>{held.name}</ReplayMask>
          {WORDS.HELD_LINE.TAIL}
        </>
      }
    />
  );
}

/** What to do where GitHub does not come back: an account it shows as installed is another workspace's, named where the window knows it. */
function StuckHint({ held }: { held: readonly GitHubHeldElsewhere[] }): React.JSX.Element {
  return (
    <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {WORDS.STUCK.LEAD}
      {held.length === 0 ? (
        WORDS.STUCK.ANOTHER
      ) : (
        <ReplayMask>{orList(held.map(({ name }) => name))}</ReplayMask>
      )}
      {WORDS.STUCK.TAIL}
    </Text>
  );
}

/** The App's tab before it is installed: one press sends the browser to GitHub's install page, then waits for the install to land. */
function AppInstall({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const held = useHeldElsewhere(workspaceId);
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
        <StuckHint held={held} />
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
      {held.map((one) => (
        <HeldElsewhereNotice key={one.workspaceId} held={one} />
      ))}
      <ProviderButton
        provider={MARK_PROVIDER.GITHUB}
        name="GitHub"
        words={WORDS.INSTALL}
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
  checks,
  onTaken,
}: {
  workspaceId: string;
  list: Checklist;
  checks: Checks;
  /** Hears that the service took a check, which may change what the member's token reaches for the workspace. */
  onTaken: () => void;
}): React.JSX.Element {
  const { mutateAsync: setAppRepository } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_APP_REPOSITORY_SET),
  );

  const manages = useManages(workspaceId);

  // The refusal stands in the window's mutations, which `checks` reads.
  const toggle = (repository: string, checked: boolean) => {
    setAppRepository({ workspaceId, repository, checked }).then(onTaken, () => undefined);
  };

  return (
    <RepositoryChecklist
      list={list}
      readOnly={!manages}
      refusal={checks.refusal}
      onToggle={toggle}
    />
  );
}

/** The token's tab: the paste while the member holds no token, then every repository it may push to, checked where the workspace reaches it on a token. */
function TokenRepositoriesTab({
  tokens,
  list,
  checks,
}: {
  tokens: TokenRepositories;
  list: Checklist;
  checks: Checks;
}): React.JSX.Element {
  const save = useGitHubTokenSave();
  const held = useHeldToken();

  if (!held) return <GitHubTokenPaste onSave={save} />;

  // The refusal stands in the window's mutations, which `checks` reads.
  const toggle = (repository: string, checked: boolean) => {
    void tokens.change(repository, checked);
  };

  return <RepositoryChecklist list={list} refusal={checks.refusal} onToggle={toggle} />;
}

/**
 * Setup's GitHub step for `workspaceId`; `onReached` hears whether a
 * repository the service has taken is checked on either tab. Note that the
 * host holds the workspace's repositories and its token repositories while
 * the step stands, and asks again as the window comes back from the install
 * in the browser, so the step reads none of its own. The App's tab opens
 * first, but where the workspace reaches repositories on a token alone, as
 * after Back, the token's does; the tab opened stands once both are read,
 * so unchecking the token's last repository never moves it.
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
  // Note that only what the App reaches leaves the token's tab, so a token's reach of a repository unchecked on the App stays in sight; the token's list leaves out what the App reaches, so each App check the service takes reads it again.
  const onApp = new Set(app.checked.map((one) => one.toLowerCase()));
  const token = tokenChecklist(listing, tokens, onApp);
  const appChecks = useChecks(ACT_KIND.WORKSPACE_APP_REPOSITORY_SET, workspaceId);
  const tokenChecks = useChecks(ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET, workspaceId);
  const reached = confirmedOf(app.checked, appChecks) + confirmedOf(token.checked, tokenChecks) > 0;

  // Note that an App check moves what the token's list holds only once the list is read again, so setup hears nothing new while either is out, rather than a Skip over a repository agents still reach.
  const rereading =
    useIsMutating({ mutationKey: tokenRepositoriesRetryMutation().mutationKey }) > 0;

  const holding = appChecks.settling || rereading;

  useEffect(() => {
    if (!holding) onReached(reached);
  }, [reached, holding, onReached]);
  // Note that an App installed on no repositories offers its install again, since GitHub's page is where the App is given one.
  const installed = listing.data?.installed === true && app.rows.length > 0;
  const onTokenAlone = !installed && token.checked.length > 0;
  const opening = onTokenAlone ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP;

  const read =
    (listing.data !== undefined || listing.isError) &&
    tokens.read !== TOKEN_REPOSITORIES_READ.READING;

  useEffect(() => {
    if (read) setChosen((was) => was ?? opening);
  }, [read, opening]);
  const tab = chosen ?? opening;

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
        <TokenRepositoriesTab tokens={tokens} list={token} checks={tokenChecks} />
      ) : installed ? (
        <AppRepositories
          workspaceId={workspaceId}
          list={app}
          checks={appChecks}
          onTaken={tokens.retry}
        />
      ) : (
        <AppInstall workspaceId={workspaceId} />
      )}
    </Stack>
  );
}
