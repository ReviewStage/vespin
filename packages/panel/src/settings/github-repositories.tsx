import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
} from "@repo/features/github-repositories-wire";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  type RepositoryChecklist,
  repositoriesToggled,
  repositoryChoice,
  repositoryNames,
} from "@repo/features/github-repository-choice";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SELECTION_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { githubTokenQuery, useRead } from "@repo/host/react";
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
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { repositoryListsQuery } from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
import { type TokenRepositories, useTokenRepositories } from "./workspace-token-repositories.js";

const WORDS = {
  ...REPOSITORY_CHOICE_WORDS,
  TABS: "How agents reach your repositories",
  LIST: "Repositories agents reach",
} as const;

function emptyWords(listing: UseQueryResult<GitHubRepositoriesAnswer>): string {
  if (listing.data !== undefined) return WORDS.NONE;

  return listing.isError ? WORDS.NOT_READ : WORDS.READING;
}

export interface RepositorySelection {
  readonly listing: UseQueryResult<GitHubRepositoriesAnswer>;
  readonly tokens: TokenRepositories;
  readonly app: RepositoryChecklist;
  readonly token: RepositoryChecklist;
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
  const [appDraft, setAppDraft] = useState(NO_REPOSITORY_DRAFT);
  const [tokenDraft, setTokenDraft] = useState(NO_REPOSITORY_DRAFT);
  const [saving, setSaving] = useState(false);
  const setApp = useMutation(actMutation(ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET));
  const setToken = useMutation(actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET));

  const { app, token, appRequest, tokenRequest } = repositoryChoice({
    workspaceId,
    answer: listing.data,
    tokenListed: tokens.listed,
    appDraft,
    tokenDraft,
  });

  const changed = appRequest !== undefined || tokenRequest !== undefined;

  const send = async () => {
    if (appRequest !== undefined) {
      await setApp.mutateAsync(appRequest);
      setAppDraft(NO_REPOSITORY_DRAFT);
      tokens.retry();
    }

    if (tokenRequest !== undefined) {
      await setToken.mutateAsync(tokenRequest);
      setTokenDraft(NO_REPOSITORY_DRAFT);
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
    toggleApp: (names, checked) => setAppDraft(repositoriesToggled(names, checked)),
    toggleToken: (names, checked) => setTokenDraft(repositoriesToggled(names, checked)),
    save,
  };
}

function countOf(checked: number): string | undefined {
  return checked === 0 ? undefined : String(checked);
}

export function useHeldToken(): boolean | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const held = useRead(githubTokenQuery(accountId));

  if (held.standing === HELD_STANDING.NEVER) return undefined;
  const token = heldValue(held)?.token;

  return token != null && token.sending !== true;
}

function useManages(workspaceId: string): boolean {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);

  return workspace === undefined || managesWorkspace(workspace);
}

function Checklist({
  list,
  unread,
  readOnly = false,
  disabled,
  onToggle,
}: {
  list: RepositoryChecklist;
  unread: string;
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
    const { owner, name } = repositoryNames(one.fullName);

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

  const empty = list.rows.length === 0 ? unread : WORDS.NO_MATCH;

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
    <Checklist
      list={selection.app}
      unread={emptyWords(selection.listing)}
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
    <Checklist
      list={selection.token}
      unread={emptyWords(selection.listing)}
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
