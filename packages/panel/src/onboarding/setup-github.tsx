import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  GITHUB_APPROVAL_WORDS,
  GITHUB_HELD_WORDS,
  type GitHubHeldElsewhere,
  githubApprovalPending,
  githubHeldElsewhere,
  githubHeldVerb,
} from "@repo/features/github-held-elsewhere";
import {
  byLastPushed,
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  andList,
  loadingWords,
  noMatchWords,
  readFailedWords,
  SELECTION_WORDS,
  TERM,
} from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import {
  Badge,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHECKBOX_SIZE,
  CHOICE_BAR_LOOK,
  CHOICE_DENSITY,
  CHOICE_LOOK,
  CHOICE_SELECT,
  Checkbox,
  ChoiceBar,
  ChoiceList,
  type ChoiceOption,
  ErrorLine,
  GAP,
  MARK_PROVIDER,
  NoticeCard,
  PROVIDER_MARK_SIZE,
  ProviderButton,
  ProviderMark,
  RepositoryPicture,
  SCROLL_SIZE,
  ScrollArea,
  SearchField,
  SettingsLine,
  SettingsSection,
  Stack,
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
import { useEffect, useRef, useState } from "react";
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
import { replayMaskedError } from "../settings/marks.js";
import {
  TOKEN_REPOSITORIES_READ,
  type TokenRepositories,
  useTokenRepositories,
} from "../settings/workspace-token-repositories.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";

const WORDS = {
  TABS: "How agents reach your repositories",
  APP: "GitHub App",
  TOKEN: "Personal access token",
  INSTALL: "Install on GitHub",
  CONNECT_DIFFERENT: "Connect a different account",
  TOKEN_INSTEAD: "Use a personal access token instead",
  TOKEN_QUIET: "Use a personal access token",
  CONNECT: "Connect",
  OPENING: "Opening GitHub",
  WAITING: "Waiting for GitHub",
  OPEN_AGAIN: "Open GitHub again",
  LIST: "Repositories agents reach",
  SEARCH: "Search repositories",
  PRIVATE: "Private",
  NOT_YOURS: "Added by a teammate",
  NONE: "No repositories",
  NO_MATCH: noMatchWords(TERM.REPOSITORY),
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords("the repositories"),
} as const;

interface ListedRepository {
  readonly fullName: string;
  readonly private?: boolean | undefined;
  readonly disabled?: string | undefined;
}

interface Checklist {
  readonly rows: readonly ListedRepository[];
  readonly checked: readonly string[];
  readonly empty: string;
}

function appChecklist(listing: UseQueryResult<GitHubRepositoriesAnswer>): Checklist {
  const reached = (listing.data?.repositories ?? []).filter(
    ({ access }) => access !== GITHUB_ACCESS.TOKEN,
  );

  const unchecked = listing.data?.unchecked ?? [];
  const off = new Set(unchecked.map((one) => one.fullName.toLowerCase()));
  const byName = new Map<string, GitHubRepository>();

  for (const one of [...reached, ...unchecked]) byName.set(one.fullName.toLowerCase(), one);

  const repositories = [...byName.values()].sort(byLastPushed);

  return {
    rows: repositories.map((one) => ({ fullName: one.fullName, private: one.private })),
    checked: repositories.flatMap((one) =>
      off.has(one.fullName.toLowerCase()) ? [] : [one.fullName],
    ),
    empty: WORDS.NONE,
  };
}

function tokenListed(
  listed: readonly WorkspaceTokenRepository[],
  onApp: ReadonlySet<string>,
): readonly WorkspaceTokenRepository[] {
  return listed.filter((one) => !onApp.has(one.fullName.toLowerCase()));
}

function tokenChecklist(
  listing: UseQueryResult<GitHubRepositoriesAnswer>,
  tokens: TokenRepositories,
  onApp: ReadonlySet<string>,
): Checklist {
  const listed = tokenListed(tokens.listed, onApp);
  const held = new Map(listed.map((one) => [one.fullName.toLowerCase(), one]));
  const byName = new Map<string, GitHubRepository>();
  const { repositories = [], addable } = listing.data ?? {};
  const onToken = repositories.filter((one) => one.access === GITHUB_ACCESS.TOKEN);

  for (const one of [...onToken, ...(addable ?? [])]) {
    const key = one.fullName.toLowerCase();

    if (!onApp.has(key)) byName.set(key, one);
  }

  const offered = [...byName.values()].sort(byLastPushed);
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

  const checked = rows.flatMap((one) =>
    held.has(one.fullName.toLowerCase()) ? [one.fullName] : [],
  );

  return { rows, checked, empty };
}

function countOf(checked: number): string | undefined {
  return checked === 0 ? undefined : String(checked);
}

function useHeldToken(): boolean | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const held = useQuery(githubTokenQuery(accountId));

  const token = held.data?.token;

  if (held.data === undefined && !held.isError) return undefined;

  return !held.isError && token != null && token.sending !== true;
}

function useManages(workspaceId: string): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace === undefined || managesWorkspace(workspace);
}

const APP_CHECK_KINDS = [ACT_KIND.WORKSPACE_APP_REPOSITORY_SET] as const;

const TOKEN_CHECK_KINDS = [
  ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET,
  ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET,
] as const;

type CheckKind = (typeof APP_CHECK_KINDS | typeof TOKEN_CHECK_KINDS)[number];

type CheckSent = ActVariables<CheckKind>;

interface CheckStanding {
  readonly key: string;
  readonly checked: boolean;
  readonly pending: boolean;
  readonly refusal: string | undefined;
}

interface Checks {
  readonly refusal: string | undefined;
  readonly unconfirmed: ReadonlySet<string>;
  readonly settling: boolean;
}

function standingOf(
  mutation: Mutation<unknown, Error, CheckSent>,
  workspaceId: string,
): readonly CheckStanding[] {
  const { variables, status, error } = mutation.state;

  if (variables === undefined || variables.workspaceId !== workspaceId) return [];
  const names = "repositories" in variables ? variables.repositories : [variables.repository];

  return names.map((name) => ({
    key: name.toLowerCase(),
    checked: "checked" in variables ? variables.checked : variables.added,
    pending: status === "pending",
    refusal: status === "error" ? error?.message : undefined,
  }));
}

function useChecks(kinds: readonly CheckKind[], workspaceId: string): Checks {
  const sent = useMutationState<readonly CheckStanding[], Mutation<unknown, Error, CheckSent>>({
    filters: {
      predicate: ({ options }) => kinds.some((kind) => kind === options.mutationKey?.[0]),
    },
    select: (mutation) => standingOf(mutation, workspaceId),
  });

  const latest = new Map<string, CheckStanding>();

  for (const one of sent.flat()) {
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

function confirmedOf(checked: readonly string[], checks: Checks): number {
  return checked.filter((one) => !checks.unconfirmed.has(one.toLowerCase())).length;
}

function namesOf(fullName: string) {
  const slash = fullName.indexOf("/");

  return { owner: fullName.slice(0, slash), name: fullName.slice(slash + 1) };
}

function RepositoryChecklist({
  list,
  readOnly = false,
  refusal,
  onToggle,
  onToggleEvery,
}: {
  list: Checklist;
  readOnly?: boolean;
  refusal: string | undefined;
  onToggle: (fullName: string, checked: boolean) => void;
  onToggleEvery: (fullNames: readonly string[], checked: boolean) => void;
}): React.JSX.Element {
  const pictures = useRepositoryPictures();
  const [query, setQuery] = useState("");
  const sought = query.trim().toLowerCase();
  const shown = list.rows.filter((one) => one.fullName.toLowerCase().includes(sought));
  const choosable = shown.flatMap((one) => (one.disabled === undefined ? [one.fullName] : []));
  const chosen = choosable.filter((one) => list.checked.includes(one));

  const every = chosen.length === choosable.length;

  const chooseEvery = (all: boolean) => {
    onToggleEvery(all ? choosable.filter((one) => !chosen.includes(one)) : chosen, all);
  };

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
        {readOnly || choosable.length === 0 ? null : (
          <div className="box-content flex min-h-ui-24 items-center px-settings-row-inline py-row-inset">
            <Checkbox
              size={CHECKBOX_SIZE.CHOICE}
              checked={every}
              mixed={chosen.length > 0 && !every}
              onChange={chooseEvery}
            >
              {SELECTION_WORDS.SELECT_ALL}
            </Checkbox>
          </div>
        )}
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

function useHeldElsewhere(workspaceId: string): readonly GitHubHeldElsewhere[] {
  return githubHeldElsewhere(useAppStateSlice(selectWorkspaces) ?? [], workspaceId);
}

function HeldElsewhereNotice({
  workspaceId,
  held,
}: {
  workspaceId: string;
  held: GitHubHeldElsewhere;
}): React.JSX.Element {
  const moveGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_MOVE));
  const refusal = moveGitHub.error?.message;

  const move = () => {
    void moveGitHub
      .mutateAsync({ workspaceId, sourceWorkspaceId: held.workspaceId })
      .catch(() => undefined);
  };

  return (
    <Stack gap={GAP.CONTROL}>
      <NoticeCard
        glyph={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
        title={
          <>
            <ReplayMask>{andList(held.logins)}</ReplayMask>
            {githubHeldVerb(held)}
            <ReplayMask>{held.name}</ReplayMask>
          </>
        }
        line={
          held.canMove ? (
            GITHUB_HELD_WORDS.MOVE_LINE
          ) : (
            <>
              {GITHUB_HELD_WORDS.HELD_LINE.LEAD}
              <ReplayMask>{held.name}</ReplayMask>
              {GITHUB_HELD_WORDS.HELD_LINE.TAIL}
            </>
          )
        }
        actions={
          held.canMove ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={moveGitHub.isPending}
              busyLabel={GITHUB_HELD_WORDS.MOVING}
              onClick={move}
            >
              {GITHUB_HELD_WORDS.MOVE_PREFIX}
              <ReplayMask>{held.name}</ReplayMask>
            </Button>
          ) : undefined
        }
      />
      <ErrorLine
        error={replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
      />
    </Stack>
  );
}

export function HeldElsewhereNotices({
  workspaceId,
}: {
  workspaceId: string;
}): React.JSX.Element | null {
  const held = useHeldElsewhere(workspaceId);

  if (held.length === 0) return null;

  return (
    <>
      {held.map((one) => (
        <HeldElsewhereNotice key={one.workspaceId} workspaceId={workspaceId} held={one} />
      ))}
    </>
  );
}

export function useGitHubApprovalPending(workspaceId: string | undefined): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace !== undefined && githubApprovalPending(workspace);
}

export function AppInstall({
  workspaceId,
  onTokenInstead,
}: {
  workspaceId: string;
  onTokenInstead?: (() => void) | undefined;
}): React.JSX.Element {
  const held = useHeldElsewhere(workspaceId);
  const movable = held.filter((one) => one.canMove);
  const readOnlyHeld = held.filter((one) => !one.canMove);
  const pending = useGitHubApprovalPending(workspaceId);
  const connectGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_CONNECT));
  const moveGitHub = useMutation(actMutation(ACT_KIND.WORKSPACE_GITHUB_MOVE));
  const [movingFrom, setMovingFrom] = useState<string | undefined>(undefined);
  const [opened, setOpened] = useState(false);
  const refusal = moveGitHub.error?.message ?? connectGitHub.error?.message;

  const install = () => {
    void connectGitHub.mutateAsync({ workspaceId }).then(
      () => setOpened(true),
      () => undefined,
    );
  };

  const moveFrom = (sourceWorkspaceId: string) => {
    setMovingFrom(sourceWorkspaceId);
    void moveGitHub
      .mutateAsync({ workspaceId, sourceWorkspaceId })
      .catch(() => undefined)
      .finally(() => setMovingFrom(undefined));
  };

  const error = (
    <ErrorLine error={replayMaskedError(refusedShown(refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))} />
  );

  const tokenGate =
    onTokenInstead === undefined ? null : (
      <Button variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.GATE} onClick={onTokenInstead}>
        {WORDS.TOKEN_INSTEAD}
      </Button>
    );

  if (pending) {
    return (
      <Stack gap={GAP.CONTROL}>
        <NoticeCard
          glyph={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
          title={GITHUB_APPROVAL_WORDS.WAITING}
          line={GITHUB_APPROVAL_WORDS.CONNECT_OR_ANOTHER}
          actions={
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={connectGitHub.isPending}
              busyLabel={WORDS.OPENING}
              onClick={install}
            >
              {WORDS.CONNECT}
            </Button>
          }
        />
        <HeldElsewhereNotices workspaceId={workspaceId} />
        {tokenGate}
        {error}
      </Stack>
    );
  }

  if (opened) {
    return (
      <Stack gap={GAP.CONTROL}>
        <HeldElsewhereNotices workspaceId={workspaceId} />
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
        {tokenGate}
        {error}
      </Stack>
    );
  }

  if (movable.length > 0) {
    return (
      <Stack gap={GAP.FIELD}>
        <Stack gap={GAP.CONTROL}>
          {movable.map((one, index) => (
            <Button
              key={one.workspaceId}
              variant={index === 0 ? BUTTON_VARIANT.INK : BUTTON_VARIANT.OUTLINE}
              size={BUTTON_SIZE.GATE}
              icon={<ProviderMark provider={MARK_PROVIDER.GITHUB} size={PROVIDER_MARK_SIZE.ICON} />}
              busy={moveGitHub.isPending && movingFrom === one.workspaceId}
              busyLabel={GITHUB_HELD_WORDS.MOVING}
              disabled={moveGitHub.isPending && movingFrom !== one.workspaceId}
              onClick={() => moveFrom(one.workspaceId)}
            >
              {GITHUB_HELD_WORDS.MOVE}
              <ReplayMask>{andList(one.logins)}</ReplayMask>
              {GITHUB_HELD_WORDS.FROM}
              <ReplayMask>{one.name}</ReplayMask>
            </Button>
          ))}
          <div className="text-center">
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {GITHUB_HELD_WORDS.MOVE_LINE}
            </Text>
          </div>
          {readOnlyHeld.map((one) => (
            <HeldElsewhereNotice key={one.workspaceId} workspaceId={workspaceId} held={one} />
          ))}
          {error}
        </Stack>
        <div className="flex flex-col items-center gap-ui-2">
          <Button
            variant={BUTTON_VARIANT.QUIET}
            busy={connectGitHub.isPending}
            busyLabel={WORDS.OPENING}
            disabled={moveGitHub.isPending}
            onClick={install}
          >
            {WORDS.CONNECT_DIFFERENT}
          </Button>
          {onTokenInstead === undefined ? null : (
            <Button
              variant={BUTTON_VARIANT.QUIET}
              disabled={moveGitHub.isPending}
              onClick={onTokenInstead}
            >
              {WORDS.TOKEN_QUIET}
            </Button>
          )}
        </div>
      </Stack>
    );
  }

  return (
    <Stack gap={GAP.CONTROL}>
      <HeldElsewhereNotices workspaceId={workspaceId} />
      <ProviderButton
        provider={MARK_PROVIDER.GITHUB}
        name="GitHub"
        words={WORDS.INSTALL}
        primary
        busy={connectGitHub.isPending}
        busyLabel={WORDS.OPENING}
        onPress={install}
      />
      {tokenGate}
      {error}
    </Stack>
  );
}

function AppRepositories({
  workspaceId,
  list,
  checks,
  onTaken,
}: {
  workspaceId: string;
  list: Checklist;
  checks: Checks;
  onTaken: () => void;
}): React.JSX.Element {
  const { mutateAsync: setAppRepository } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_APP_REPOSITORY_SET),
  );

  const manages = useManages(workspaceId);

  const toggle = (repository: string, checked: boolean) => {
    setAppRepository({ workspaceId, repository, checked }).then(onTaken, () => undefined);
  };

  return (
    <RepositoryChecklist
      list={list}
      readOnly={!manages}
      refusal={checks.refusal}
      onToggle={toggle}
      onToggleEvery={(repositories, checked) => {
        for (const one of repositories) toggle(one, checked);
      }}
    />
  );
}

function useEveryTokenRepository(
  open: boolean,
  held: boolean,
  list: Checklist,
  app: Checklist,
  tokens: TokenRepositories,
): void {
  const picked = useRef(false);
  const none = list.checked.length === 0;
  const { changeEvery } = tokens;

  useEffect(() => {
    if (picked.current || !held || !open) return;

    if (!none) {
      picked.current = true;

      return;
    }

    const onApp = new Set(app.rows.map((one) => one.fullName.toLowerCase()));

    const every = list.rows
      .map((one) => one.fullName)
      .filter((one) => !onApp.has(one.toLowerCase()));

    if (every.length === 0) return;
    picked.current = true;
    changeEvery(every, true);
  }, [held, open, none, list.rows, app.rows, changeEvery]);
}

function TokenRepositoriesTab({
  held,
  tokens,
  list,
  checks,
}: {
  held: boolean;
  tokens: TokenRepositories;
  list: Checklist;
  checks: Checks;
}): React.JSX.Element {
  const save = useGitHubTokenSave();

  if (!held) return <GitHubTokenPaste onSave={save} />;

  const toggle = (repository: string, checked: boolean) => {
    void tokens.change(repository, checked);
  };

  return (
    <RepositoryChecklist
      list={list}
      refusal={checks.refusal}
      onToggle={toggle}
      onToggleEvery={tokens.changeEvery}
    />
  );
}

export interface GitHubReached {
  readonly access: GitHubAccess | undefined;
  readonly known: boolean;
}

export function GitHubSetup({
  workspaceId,
  onReached,
}: {
  workspaceId: string;
  onReached: (reached: GitHubReached) => void;
}): React.JSX.Element {
  const listing = useQuery(repositoryListsQuery(workspaceId));
  const tokens = useTokenRepositories(workspaceId);
  const [chosen, setChosen] = useState<GitHubAccess | undefined>(undefined);
  const app = appChecklist(listing);
  const onApp = new Set(app.checked.map((one) => one.toLowerCase()));
  const token = tokenChecklist(listing, tokens, onApp);
  const appChecks = useChecks(APP_CHECK_KINDS, workspaceId);
  const tokenChecks = useChecks(TOKEN_CHECK_KINDS, workspaceId);

  const access =
    confirmedOf(app.checked, appChecks) > 0
      ? GITHUB_ACCESS.APP
      : confirmedOf(token.checked, tokenChecks) > 0
        ? GITHUB_ACCESS.TOKEN
        : undefined;

  const known = listing.data !== undefined && tokens.read === TOKEN_REPOSITORIES_READ.READY;

  const rereading =
    useIsMutating({ mutationKey: tokenRepositoriesRetryMutation().mutationKey }) > 0;

  const holding = appChecks.settling || rereading;

  useEffect(() => {
    if (!holding) onReached({ access, known });
  }, [access, known, holding, onReached]);
  const installed = listing.data?.installed === true && app.rows.length > 0;
  const held = useHeldToken();
  const onTokenAlone = !installed && (held === true || token.checked.length > 0);
  const opening = onTokenAlone ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP;

  const read =
    held !== undefined &&
    (listing.data !== undefined || listing.isError) &&
    tokens.read !== TOKEN_REPOSITORIES_READ.READING;

  useEffect(() => {
    if (read) setChosen((was) => was ?? opening);
  }, [read, opening]);
  const tab = chosen ?? opening;
  useEveryTokenRepository(known && tab === GITHUB_ACCESS.TOKEN, held === true, token, app, tokens);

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
        <TokenRepositoriesTab
          held={held === true}
          tokens={tokens}
          list={token}
          checks={tokenChecks}
        />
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
