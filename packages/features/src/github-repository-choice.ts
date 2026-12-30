import {
  byLastPushed,
  GITHUB_ACCESS,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
  type WorkspaceTokenRepository,
} from "./github-repositories-wire.js";
import { loadingWords, noMatchWords, readFailedWords, TERM } from "./words.js";
import { TOKEN_REPOSITORIES_MAX, type WorkspaceGithubInstallation } from "./workspace-wire.js";

export const REPOSITORY_CHOICE_WORDS = {
  APP: "GitHub App",
  TOKEN: "Personal access token",
  SEARCH: "Search repositories",
  PRIVATE: "Private",
  NOT_YOURS: "Added by a teammate",
  NONE: "No repositories",
  NO_MATCH: noMatchWords(TERM.REPOSITORY),
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords("the repositories"),
} as const;

export function removeRepositoryQuestion(fullName: string) {
  return {
    title: `Remove ${fullName}?`,
    body: "Agents in this workspace can't use it until someone adds it again.",
    verb: "Remove repository",
  } as const;
}

export type ShownGitHubAccount = Pick<WorkspaceGithubInstallation, "login" | "active"> &
  Partial<Pick<WorkspaceGithubInstallation, "installationId">>;

export interface ListedGitHubAccount {
  readonly key: string | number;
  readonly login: string;
  readonly repositories: readonly GitHubRepository[];
}

const NO_REPOSITORIES: readonly GitHubRepository[] = [];

function repositoriesByOwner(
  repositories: readonly GitHubRepository[],
): ReadonlyMap<string, readonly GitHubRepository[]> {
  const byOwner = new Map<string, GitHubRepository[]>();

  for (const one of repositories) {
    if (one.access === GITHUB_ACCESS.TOKEN) continue;
    const key = one.owner.toLowerCase();
    const owned = byOwner.get(key);

    if (owned === undefined) byOwner.set(key, [one]);
    else owned.push(one);
  }

  return byOwner;
}

export function listedGitHubAccounts(
  answer: GitHubRepositoriesAnswer,
  accounts: readonly ShownGitHubAccount[],
): readonly ListedGitHubAccount[] {
  const byOwner = repositoriesByOwner(answer.repositories);

  return accounts.map((account) => {
    const listed = answer.installations?.find(
      (one) => one.installationId === account.installationId,
    );

    const login = listed?.login ?? account.login;

    return {
      key: account.installationId ?? account.login,
      login,
      repositories: byOwner.get(login.toLowerCase()) ?? NO_REPOSITORIES,
    };
  });
}

export interface TokenRepositoryOwner {
  readonly login: string;
  readonly repositories: readonly WorkspaceTokenRepository[];
}

export function tokenRepositoryOwners(
  listed: readonly WorkspaceTokenRepository[],
): readonly TokenRepositoryOwner[] {
  const byOwner = new Map<string, { login: string; repositories: WorkspaceTokenRepository[] }>();

  for (const repository of listed) {
    const { owner: login } = repositoryNames(repository.fullName);
    const key = login.toLowerCase();
    const owner = byOwner.get(key);

    if (owner === undefined) byOwner.set(key, { login, repositories: [repository] });
    else owner.repositories.push(repository);
  }

  return [...byOwner.values()].sort((one, other) =>
    one.login.localeCompare(other.login, undefined, { sensitivity: "base" }),
  );
}

export function repositoryNames(fullName: string) {
  const slash = fullName.indexOf("/");

  return { owner: fullName.slice(0, slash), name: fullName.slice(slash + 1) };
}

interface ChoosableRepository {
  readonly fullName: string;
  readonly private?: boolean | undefined;
  readonly disabled?: string | undefined;
}

export interface RepositoryChecklist {
  readonly rows: readonly ChoosableRepository[];
  readonly checked: readonly string[];
}

export type RepositoryDraft = ReadonlyMap<string, boolean>;

export const NO_REPOSITORY_DRAFT: RepositoryDraft = new Map();

interface RepositoryChanges {
  readonly checked: readonly string[];
  readonly unchecked: readonly string[];
}

function appChecklist(answer: GitHubRepositoriesAnswer | undefined): RepositoryChecklist {
  const reached = (answer?.repositories ?? []).filter(
    ({ access }) => access !== GITHUB_ACCESS.TOKEN,
  );

  const unchecked = answer?.unchecked ?? [];
  const off = new Set(unchecked.map((one) => one.fullName.toLowerCase()));
  const byName = new Map<string, GitHubRepository>();

  for (const one of [...reached, ...unchecked]) byName.set(one.fullName.toLowerCase(), one);

  const repositories = [...byName.values()].sort(byLastPushed);

  return {
    rows: repositories.map((one) => ({ fullName: one.fullName, private: one.private })),
    checked: repositories.flatMap((one) =>
      off.has(one.fullName.toLowerCase()) ? [] : [one.fullName],
    ),
  };
}

function tokenChecklist(
  answer: GitHubRepositoriesAnswer | undefined,
  tokenListed: readonly WorkspaceTokenRepository[],
  onApp: ReadonlySet<string>,
): RepositoryChecklist {
  const listed = tokenListed.filter((one) => !onApp.has(one.fullName.toLowerCase()));
  const held = new Map(listed.map((one) => [one.fullName.toLowerCase(), one]));
  const byName = new Map<string, GitHubRepository>();
  const { repositories = [], addable = [] } = answer ?? {};
  const onToken = repositories.filter((one) => one.access === GITHUB_ACCESS.TOKEN);

  for (const one of [...onToken, ...addable]) {
    const key = one.fullName.toLowerCase();

    if (!onApp.has(key)) byName.set(key, one);
  }

  const offered = [...byName.values()].sort(byLastPushed);
  const unnamed = listed.filter((one) => !byName.has(one.fullName.toLowerCase()));

  const rows = [...offered, ...unnamed].map((one): ChoosableRepository => {
    const mine = held.get(one.fullName.toLowerCase())?.removable !== false;

    return {
      fullName: one.fullName,
      private: "private" in one ? one.private : undefined,
      disabled: mine ? undefined : REPOSITORY_CHOICE_WORDS.NOT_YOURS,
    };
  });

  const checked = rows.flatMap((one) =>
    held.has(one.fullName.toLowerCase()) ? [one.fullName] : [],
  );

  return { rows, checked };
}

function drafted(saved: RepositoryChecklist, draft: RepositoryDraft): RepositoryChecklist {
  const held = new Set(saved.checked);

  return {
    ...saved,
    checked: saved.rows.flatMap(({ fullName }) =>
      (draft.get(fullName.toLowerCase()) ?? held.has(fullName)) ? [fullName] : [],
    ),
  };
}

function changesOf(saved: RepositoryChecklist, shown: RepositoryChecklist): RepositoryChanges {
  const before = new Set(saved.checked);
  const after = new Set(shown.checked);

  return {
    checked: shown.checked.filter((one) => !before.has(one)),
    unchecked: saved.checked.filter((one) => !after.has(one)),
  };
}

function hasChanges({ checked, unchecked }: RepositoryChanges): boolean {
  return checked.length + unchecked.length > 0;
}

export function repositoriesToggled(names: readonly string[], checked: boolean) {
  return (draft: RepositoryDraft): RepositoryDraft =>
    new Map([...draft, ...names.map((one) => [one.toLowerCase(), checked] as const)]);
}

function appRequest(workspaceId: string, { checked, unchecked }: RepositoryChanges) {
  if (checked.length === 0) return { workspaceId, repositories: unchecked, checked: false };

  return {
    workspaceId,
    repositories: checked,
    checked: true,
    ...(unchecked.length > 0 && { alsoUnchecked: unchecked }),
  };
}

function tokenRequest(workspaceId: string, { checked, unchecked }: RepositoryChanges) {
  if (checked.length === 0) return { workspaceId, repositories: unchecked, added: false };

  return {
    workspaceId,
    repositories: checked,
    added: true,
    ...(unchecked.length > 0 && { alsoRemoved: unchecked }),
  };
}

function tokenRequests(workspaceId: string, { checked, unchecked }: RepositoryChanges) {
  const count = Math.ceil(Math.max(checked.length, unchecked.length) / TOKEN_REPOSITORIES_MAX);

  return Array.from({ length: count }, (_, index) => {
    const start = index * TOKEN_REPOSITORIES_MAX;
    const end = start + TOKEN_REPOSITORIES_MAX;

    return tokenRequest(workspaceId, {
      checked: checked.slice(start, end),
      unchecked: unchecked.slice(start, end),
    });
  });
}

export function repositoryChoice({
  workspaceId,
  answer,
  tokenListed,
  appDraft,
  tokenDraft,
}: {
  readonly workspaceId: string;
  readonly answer: GitHubRepositoriesAnswer | undefined;
  readonly tokenListed: readonly WorkspaceTokenRepository[];
  readonly appDraft: RepositoryDraft;
  readonly tokenDraft: RepositoryDraft;
}) {
  const appSaved = appChecklist(answer);
  const app = drafted(appSaved, appDraft);
  const onApp = new Set(app.checked.map((one) => one.toLowerCase()));
  const tokenSaved = tokenChecklist(answer, tokenListed, onApp);
  const token = drafted(tokenSaved, tokenDraft);
  const appChanges = changesOf(appSaved, app);

  const tokenChanges = {
    checked: changesOf(tokenSaved, token).checked,
    unchecked: tokenListed.flatMap(({ fullName }) =>
      tokenDraft.get(fullName.toLowerCase()) === false ? [fullName] : [],
    ),
  };

  return {
    app,
    token,
    appRequest: hasChanges(appChanges) ? appRequest(workspaceId, appChanges) : undefined,
    tokenRequest: hasChanges(tokenChanges) ? tokenRequest(workspaceId, tokenChanges) : undefined,
  };
}

export interface WorkspaceRepository {
  readonly fullName: string;
  readonly private?: boolean | undefined;
  readonly checked: boolean;
  readonly saved: boolean;
  readonly onApp: boolean;
  readonly locked: boolean;
  readonly note?: string | undefined;
}

export interface WorkspaceRepositoryAccount {
  readonly login: string;
  readonly connected: boolean;
  readonly repositories: readonly WorkspaceRepository[];
}

function sameWords(one: string, other: string): number {
  return one.localeCompare(other, undefined, { sensitivity: "base" });
}

function repositoryAccounts(
  repositories: readonly WorkspaceRepository[],
  connected: readonly string[],
): readonly WorkspaceRepositoryAccount[] {
  const byLogin = new Map<
    string,
    { login: string; connected: boolean; repositories: WorkspaceRepository[] }
  >();

  for (const login of connected) {
    byLogin.set(login.toLowerCase(), { login, connected: true, repositories: [] });
  }

  for (const repository of repositories) {
    const { owner: login } = repositoryNames(repository.fullName);
    const key = login.toLowerCase();
    const account = byLogin.get(key);

    if (account === undefined) {
      byLogin.set(key, { login, connected: false, repositories: [repository] });
    } else {
      account.repositories.push(repository);
    }
  }

  return [...byLogin.values()]
    .map((account) => ({
      ...account,
      repositories: account.repositories.toSorted((one, other) =>
        sameWords(one.fullName, other.fullName),
      ),
    }))
    .sort((one, other) => sameWords(one.login, other.login));
}

export function workspaceRepositories({
  workspaceId,
  manages,
  accounts,
  answer,
  tokenListed,
  draft,
}: {
  readonly workspaceId: string;
  readonly manages: boolean;
  readonly accounts: readonly ShownGitHubAccount[];
  readonly answer: GitHubRepositoriesAnswer | undefined;
  readonly tokenListed: readonly WorkspaceTokenRepository[];
  readonly draft: RepositoryDraft;
}) {
  const appSaved = appChecklist(
    answer === undefined || manages ? answer : { ...answer, unchecked: [] },
  );

  const app = drafted(appSaved, manages ? draft : NO_REPOSITORY_DRAFT);
  const onApp = new Set(app.checked.map((one) => one.toLowerCase()));
  const tokenSaved = tokenChecklist(answer, tokenListed, onApp);
  const token = drafted(tokenSaved, draft);
  const checked = new Set([...app.checked, ...token.checked].map((one) => one.toLowerCase()));

  const saved = new Set(
    [...appSaved.checked, ...tokenSaved.checked].map((one) => one.toLowerCase()),
  );

  const byName = new Map<string, WorkspaceRepository>();

  for (const { fullName, private: hidden, disabled: note } of token.rows) {
    const key = fullName.toLowerCase();

    byName.set(key, {
      fullName,
      private: hidden,
      checked: checked.has(key),
      saved: saved.has(key),
      onApp: false,
      locked: note !== undefined,
      note,
    });
  }

  for (const { fullName, private: hidden } of app.rows) {
    const key = fullName.toLowerCase();

    byName.set(key, {
      fullName,
      private: hidden,
      checked: checked.has(key),
      saved: saved.has(key),
      onApp: true,
      locked: !manages,
    });
  }

  const appChanges = changesOf(appSaved, app);
  const held = tokenListed.map(({ fullName }) => fullName);
  const unticked = held.filter((fullName) => draft.get(fullName.toLowerCase()) === false);

  const tokenChanges = {
    checked: changesOf(tokenSaved, token).checked,
    unchecked: [
      ...new Map(
        [...appChanges.unchecked, ...unticked].map((one) => [one.toLowerCase(), one] as const),
      ).values(),
    ],
  };

  return {
    accounts: repositoryAccounts(
      [...byName.values()],
      answer === undefined ? [] : listedGitHubAccounts(answer, accounts).map(({ login }) => login),
    ),
    checked: checked.size,
    tokenRequests: tokenRequests(workspaceId, tokenChanges),
    appRequest: hasChanges(appChanges) ? appRequest(workspaceId, appChanges) : undefined,
  };
}

export function repositoriesChosen(repositories: readonly WorkspaceRepository[], checked: boolean) {
  return (draft: RepositoryDraft): RepositoryDraft => {
    const next = new Map(draft);

    for (const one of repositories) {
      const key = one.fullName.toLowerCase();

      if (one.locked || one.checked === checked) continue;

      const drafted = next.delete(key);

      if (!drafted || (checked && !one.saved)) next.set(key, checked);
    }

    return next;
  };
}

export function repositoriesSettled(names: readonly string[]) {
  const settled = new Set(names.map((one) => one.toLowerCase()));

  return (draft: RepositoryDraft): RepositoryDraft =>
    new Map([...draft].filter(([key]) => !settled.has(key)));
}

export function shownRepositoryAccounts(
  accounts: readonly WorkspaceRepositoryAccount[],
  { editing, query }: { readonly editing: boolean; readonly query: string },
): readonly WorkspaceRepositoryAccount[] {
  const sought = query.trim().toLowerCase();

  return accounts.flatMap((account) => {
    const listed = account.repositories.filter(({ checked }) => editing || checked);
    const shown = listed.filter(({ fullName }) => fullName.toLowerCase().includes(sought));

    const bare =
      account.connected && listed.length === 0 && account.login.toLowerCase().includes(sought);

    return shown.length > 0 || bare ? [{ ...account, repositories: shown }] : [];
  });
}
