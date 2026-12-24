import { signedInAccountId } from "@repo/credentials/snapshot";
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
  RepositoryPicture,
  SCROLL_FADE,
  SCROLL_SIZE,
  ScrollArea,
  SearchField,
  SettingsLine,
  SettingsSection,
  Stack,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ActVariables } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { githubTokenQuery, repositoryListsQuery } from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
import { type TokenRepositories, useTokenRepositories } from "./workspace-token-repositories.js";

const WORDS = {
  TABS: "How agents reach your repositories",
  APP: "GitHub App",
  TOKEN: "Personal access token",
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

function emptyWords(listing: UseQueryResult<GitHubRepositoriesAnswer>): string {
  if (listing.data !== undefined) return WORDS.NONE;

  return listing.isError ? WORDS.NOT_READ : WORDS.READING;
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
    empty: emptyWords(listing),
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

  const checked = rows.flatMap((one) =>
    held.has(one.fullName.toLowerCase()) ? [one.fullName] : [],
  );

  return { rows, checked, empty: emptyWords(listing) };
}

type Draft = ReadonlyMap<string, boolean>;

const NO_DRAFT: Draft = new Map();

interface Changes {
  readonly checked: readonly string[];
  readonly unchecked: readonly string[];
}

function drafted(saved: Checklist, draft: Draft): Checklist {
  const held = new Set(saved.checked);

  return {
    ...saved,
    checked: saved.rows.flatMap(({ fullName }) =>
      (draft.get(fullName.toLowerCase()) ?? held.has(fullName)) ? [fullName] : [],
    ),
  };
}

function changesOf(saved: Checklist, shown: Checklist): Changes {
  const before = new Set(saved.checked);
  const after = new Set(shown.checked);

  return {
    checked: shown.checked.filter((one) => !before.has(one)),
    unchecked: saved.checked.filter((one) => !after.has(one)),
  };
}

function namesIn(list: Checklist): ReadonlySet<string> {
  return new Set(list.checked.map((one) => one.toLowerCase()));
}

function hasChanges({ checked, unchecked }: Changes): boolean {
  return checked.length + unchecked.length > 0;
}

function toggled(names: readonly string[], checked: boolean) {
  return (draft: Draft): Draft =>
    new Map([...draft, ...names.map((one) => [one.toLowerCase(), checked] as const)]);
}

function appRequest(
  workspaceId: string,
  { checked, unchecked }: Changes,
): ActVariables<typeof ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET> {
  if (checked.length === 0) return { workspaceId, repositories: unchecked, checked: false };

  return {
    workspaceId,
    repositories: checked,
    checked: true,
    ...(unchecked.length > 0 && { alsoUnchecked: unchecked }),
  };
}

function tokenRequest(
  workspaceId: string,
  { checked, unchecked }: Changes,
): ActVariables<typeof ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET> {
  if (checked.length === 0) return { workspaceId, repositories: unchecked, added: false };

  return {
    workspaceId,
    repositories: checked,
    added: true,
    ...(unchecked.length > 0 && { alsoRemoved: unchecked }),
  };
}

export interface RepositorySelection {
  readonly listing: UseQueryResult<GitHubRepositoriesAnswer>;
  readonly tokens: TokenRepositories;
  readonly app: Checklist;
  readonly token: Checklist;
  readonly changed: boolean;
  readonly saving: boolean;
  readonly refusal: string | undefined;
  readonly toggleApp: (fullNames: readonly string[], checked: boolean) => void;
  readonly toggleToken: (fullNames: readonly string[], checked: boolean) => void;
  readonly save: () => Promise<boolean>;
}

export function useRepositorySelection(workspaceId: string): RepositorySelection {
  const listing = useQuery(repositoryListsQuery(workspaceId));
  const tokens = useTokenRepositories(workspaceId);
  const [appDraft, setAppDraft] = useState(NO_DRAFT);
  const [tokenDraft, setTokenDraft] = useState(NO_DRAFT);
  const [saving, setSaving] = useState(false);
  const setApp = useMutation(actMutation(ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET));
  const setToken = useMutation(actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET));

  const appSaved = appChecklist(listing);
  const app = drafted(appSaved, appDraft);
  const tokenSaved = tokenChecklist(listing, tokens, namesIn(app));
  const token = drafted(tokenSaved, tokenDraft);
  const appChanges = changesOf(appSaved, app);

  const tokenChanges = {
    checked: changesOf(tokenSaved, token).checked,
    unchecked: tokens.listed.flatMap(({ fullName }) =>
      tokenDraft.get(fullName.toLowerCase()) === false ? [fullName] : [],
    ),
  };

  const changed = hasChanges(appChanges) || hasChanges(tokenChanges);

  const send = async () => {
    if (hasChanges(appChanges)) {
      await setApp.mutateAsync(appRequest(workspaceId, appChanges));
      setAppDraft(NO_DRAFT);
      tokens.retry();
    }

    if (hasChanges(tokenChanges)) {
      await setToken.mutateAsync(tokenRequest(workspaceId, tokenChanges));
      setTokenDraft(NO_DRAFT);
    }
  };

  const save = () => {
    setSaving(true);
    setApp.reset();
    setToken.reset();

    return send()
      .then(
        () => true,
        () => false,
      )
      .finally(() => setSaving(false));
  };

  return {
    listing,
    tokens,
    app,
    token,
    changed,
    saving,
    refusal: changed ? (setApp.error?.message ?? setToken.error?.message) : undefined,
    toggleApp: (names, checked) => setAppDraft(toggled(names, checked)),
    toggleToken: (names, checked) => setTokenDraft(toggled(names, checked)),
    save,
  };
}

function countOf(checked: number): string | undefined {
  return checked === 0 ? undefined : String(checked);
}

export function useHeldToken(): boolean | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const held = useQuery(githubTokenQuery(accountId));

  const token = held.data?.token;

  if (held.data === undefined && !held.isError) return undefined;

  return !held.isError && token != null && token.sending !== true;
}

export function useManages(workspaceId: string): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace === undefined || managesWorkspace(workspace);
}

function namesOf(fullName: string) {
  const slash = fullName.indexOf("/");

  return { owner: fullName.slice(0, slash), name: fullName.slice(slash + 1) };
}

function RepositoryChecklist({
  list,
  readOnly = false,
  disabled,
  onToggle,
}: {
  list: Checklist;
  readOnly?: boolean;
  disabled: boolean;
  onToggle: (fullNames: readonly string[], checked: boolean) => void;
}): React.JSX.Element {
  const pictures = useRepositoryPictures();
  const [query, setQuery] = useState("");
  const sought = query.trim().toLowerCase();
  const shown = list.rows.filter((one) => one.fullName.toLowerCase().includes(sought));
  const choosable = shown.flatMap((one) => (one.disabled === undefined ? [one.fullName] : []));
  const chosen = choosable.filter((one) => list.checked.includes(one));

  const every = chosen.length === choosable.length;

  const chooseEvery = (all: boolean) => {
    onToggle(all ? choosable.filter((one) => !chosen.includes(one)) : chosen, all);
  };

  const options: readonly ChoiceOption<string>[] = shown.map((one) => {
    const { owner, name } = namesOf(one.fullName);

    return {
      value: one.fullName,
      label: name,
      mark: <RepositoryPicture repository={one.fullName} pictures={pictures} />,
      state: <ReplayPrivate>{owner}</ReplayPrivate>,
      after: one.private === true ? <Badge>{WORDS.PRIVATE}</Badge> : undefined,
      detail: one.disabled,
      disabled: disabled || one.disabled !== undefined,
      replayMasked: true,
    };
  });

  const change = (next: readonly string[]) => {
    const checked = next.find((one) => !list.checked.includes(one));
    const unchecked = list.checked.find((one) => !next.includes(one));

    if (checked !== undefined) onToggle([checked], true);
    else if (unchecked !== undefined) onToggle([unchecked], false);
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
              disabled={disabled}
              onChange={chooseEvery}
            >
              {SELECTION_WORDS.SELECT_ALL}
            </Checkbox>
          </div>
        )}
        {options.length === 0 ? (
          <SettingsLine>{empty}</SettingsLine>
        ) : (
          <ScrollArea size={SCROLL_SIZE.ROWS} fade={SCROLL_FADE.EDGES}>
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
    </Stack>
  );
}

export function RepositoryAccessBar({
  selection,
  value,
  onChange,
}: {
  selection: RepositorySelection;
  value: GitHubAccess;
  onChange: (access: GitHubAccess) => void;
}): React.JSX.Element {
  const { app, token } = selection;

  return (
    <ChoiceBar<GitHubAccess>
      label={WORDS.TABS}
      items={[
        { value: GITHUB_ACCESS.APP, label: WORDS.APP, count: countOf(app.checked.length) },
        { value: GITHUB_ACCESS.TOKEN, label: WORDS.TOKEN, count: countOf(token.checked.length) },
      ]}
      value={value}
      onChange={onChange}
      look={CHOICE_BAR_LOOK.SEGMENTED}
      stretch
    />
  );
}

export function AppRepositories({
  workspaceId,
  selection,
}: {
  workspaceId: string;
  selection: RepositorySelection;
}): React.JSX.Element {
  const manages = useManages(workspaceId);

  return (
    <RepositoryChecklist
      list={selection.app}
      readOnly={!manages}
      disabled={selection.saving}
      onToggle={selection.toggleApp}
    />
  );
}

export function TokenRepositoryChecklist({
  selection,
}: {
  selection: RepositorySelection;
}): React.JSX.Element {
  return (
    <RepositoryChecklist
      list={selection.token}
      disabled={selection.saving}
      onToggle={selection.toggleToken}
    />
  );
}

export function SelectionRefusal({
  selection,
}: {
  selection: RepositorySelection;
}): React.JSX.Element {
  return (
    <ErrorLine
      error={replayMaskedError(refusedShown(selection.refusal, FAILURE_SURFACE.WORKSPACE_GITHUB))}
    />
  );
}
