import { describe, expect, it } from "vitest";
import type { GitHubRepository } from "./github-repositories-wire.js";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  type RepositoryDraft,
  repositoriesChosen,
  shownRepositoryAccounts,
  type WorkspaceRepositoryAccount,
  workspaceRepositories,
} from "./github-repository-choice.js";
import { TOKEN_REPOSITORIES_MAX } from "./workspace-wire.js";

function repository(owner: string, name: string): GitHubRepository {
  return {
    owner,
    name,
    fullName: `${owner}/${name}`,
    defaultBranch: "main",
    private: true,
    updatedAt: 1,
  };
}

const ACME = { login: "Acme", active: true } as const;

function rowNamed(accounts: readonly WorkspaceRepositoryAccount[], fullName: string) {
  const row = accounts
    .flatMap(({ repositories }) => repositories)
    .find((one) => one.fullName === fullName);

  if (row === undefined) throw new Error(`No row for ${fullName}.`);

  return row;
}

function listed(accounts: readonly WorkspaceRepositoryAccount[]) {
  return accounts.map(({ login, repositories }) => [
    login,
    repositories.map(({ fullName, checked }) => `${checked ? "+" : "-"}${fullName}`),
  ]);
}

function choice(
  draft: RepositoryDraft = NO_REPOSITORY_DRAFT,
  change: Partial<Parameters<typeof workspaceRepositories>[0]> = {},
) {
  return workspaceRepositories({
    workspaceId: "workspace",
    manages: true,
    accounts: [ACME, { login: "empty", active: true }],
    answer: {
      installed: true,
      repositories: [repository("Acme", "relay")],
      unchecked: [repository("Acme", "handbook")],
      addable: [repository("Acme", "handbook"), repository("birch", "site")],
      installationUrl: "https://github.com/apps/vespin/installations/new",
    },
    tokenListed: [{ fullName: "acme/notes", addedBy: "Ada", addedAt: 1, removable: true }],
    draft,
    ...change,
  });
}

describe("workspaceRepositories", () => {
  it("groups the App's and tokens' repositories by account, one row each", () => {
    const { accounts, checked } = choice();

    expect(listed(accounts)).toEqual([
      ["Acme", ["-Acme/handbook", "+acme/notes", "+Acme/relay"]],
      ["birch", ["-birch/site"]],
      ["empty", []],
    ]);

    expect(checked).toBe(2);
  });

  it("sends the App's ticks and a token's in their own requests", () => {
    const { accounts } = choice();

    const draft = [
      repositoriesChosen([rowNamed(accounts, "Acme/handbook")], true),
      repositoriesChosen([rowNamed(accounts, "birch/site")], true),
      repositoriesChosen([rowNamed(accounts, "acme/notes")], false),
    ].reduce((held, change) => change(held), NO_REPOSITORY_DRAFT);

    const { appRequest, tokenRequests } = choice(draft);

    expect(appRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["Acme/handbook"],
      checked: true,
    });

    expect(tokenRequests).toEqual([
      {
        workspaceId: "workspace",
        repositories: ["birch/site"],
        added: true,
        alsoRemoved: ["acme/notes"],
      },
    ]);
  });

  it("takes a token's hold too when the App's repository is unticked", () => {
    const { accounts } = choice();

    const draft = repositoriesChosen(
      [rowNamed(accounts, "Acme/relay")],
      false,
    )(NO_REPOSITORY_DRAFT);

    const { appRequest, tokenRequests } = choice(draft);

    expect(appRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["Acme/relay"],
      checked: false,
    });

    expect(tokenRequests).toEqual([
      { workspaceId: "workspace", repositories: ["Acme/relay"], added: false },
    ]);
  });

  it("splits a token's changes into requests the service accepts", () => {
    const repositories = Array.from({ length: TOKEN_REPOSITORIES_MAX + 1 }, (_, index) =>
      repository("Acme", `app-${index}`),
    );

    const large = {
      answer: {
        installed: true,
        repositories,
        installationUrl: "https://github.com/apps/vespin/installations/new",
      },
      tokenListed: [],
    };

    const every = choice(NO_REPOSITORY_DRAFT, large).accounts.flatMap((one) => one.repositories);
    const unticked = repositoriesChosen(every, false)(NO_REPOSITORY_DRAFT);
    const { tokenRequests } = choice(unticked, large);

    expect(tokenRequests.map((one) => one.repositories.length)).toEqual([
      TOKEN_REPOSITORIES_MAX,
      1,
    ]);

    expect(new Set(tokenRequests.flatMap((one) => one.repositories)).size).toBe(
      repositories.length,
    );
  });

  it("locks what a member can't change, and adds through their token what the App leaves off", () => {
    const member = {
      manages: false,
      tokenListed: [{ fullName: "acme/notes", addedBy: "Ada", addedAt: 1, removable: false }],
    };

    const { accounts } = choice(NO_REPOSITORY_DRAFT, member);
    const locked = accounts.flatMap(({ repositories }) => repositories).filter((one) => one.locked);

    expect(locked.map(({ fullName, note }) => [fullName, note])).toEqual([
      ["acme/notes", REPOSITORY_CHOICE_WORDS.NOT_YOURS],
      ["Acme/relay", undefined],
    ]);

    const every = accounts.flatMap(({ repositories }) => repositories);
    const ticked = repositoriesChosen(every, true)(NO_REPOSITORY_DRAFT);

    expect(choice(repositoriesChosen(every, false)(NO_REPOSITORY_DRAFT), member)).toMatchObject({
      appRequest: undefined,
      tokenRequests: [],
    });

    expect(choice(ticked, member)).toMatchObject({
      appRequest: undefined,
      tokenRequests: [{ repositories: ["Acme/handbook", "birch/site"], added: true }],
    });
  });

  it("never removes a repository ticked, unticked, and meanwhile added by someone else", () => {
    const added = {
      tokenListed: [{ fullName: "birch/site", addedBy: "Ada", addedAt: 1, removable: true }],
    };

    const site = (held: ReturnType<typeof choice>) => [rowNamed(held.accounts, "birch/site")];
    const ticked = repositoriesChosen(site(choice()), true)(NO_REPOSITORY_DRAFT);
    const before = repositoriesChosen(site(choice(ticked)), false)(ticked);
    const after = repositoriesChosen(site(choice(ticked, added)), false)(ticked);

    expect(choice(before, added).tokenRequests).toEqual([]);
    expect(choice(after, added).tokenRequests).toEqual([]);
  });

  it("ticks a repository again in one go once its token let it go but the save failed", () => {
    const notes = (held: ReturnType<typeof choice>) => [rowNamed(held.accounts, "acme/notes")];
    const unticked = repositoriesChosen(notes(choice()), false)(NO_REPOSITORY_DRAFT);

    const tokenSaved = {
      answer: {
        installed: true,
        repositories: [],
        addable: [repository("acme", "notes")],
        installationUrl: "https://github.com/apps/vespin/installations/new",
      },
      tokenListed: [],
    };

    const again = repositoriesChosen(notes(choice(unticked, tokenSaved)), true)(unticked);

    expect(choice(again, tokenSaved).tokenRequests).toEqual([
      { workspaceId: "workspace", repositories: ["acme/notes"], added: true },
    ]);
  });
});

describe("shownRepositoryAccounts", () => {
  const { accounts } = choice();

  it("lists only what agents can use until editing, and keeps a connected account with none", () => {
    expect(listed(shownRepositoryAccounts(accounts, { editing: false, query: "" }))).toEqual([
      ["Acme", ["+acme/notes", "+Acme/relay"]],
      ["empty", []],
    ]);

    expect(shownRepositoryAccounts(accounts, { editing: true, query: "" })).toEqual(accounts);
  });

  it("finds a repository by its name or its account's", () => {
    expect(listed(shownRepositoryAccounts(accounts, { editing: true, query: " SITE" }))).toEqual([
      ["birch", ["-birch/site"]],
    ]);

    expect(listed(shownRepositoryAccounts(accounts, { editing: false, query: "acme" }))).toEqual([
      ["Acme", ["+acme/notes", "+Acme/relay"]],
    ]);
  });
});
