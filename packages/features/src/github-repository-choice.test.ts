import { describe, expect, it } from "vitest";
import type { GitHubRepository } from "./github-repositories-wire.js";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  type RepositoryDraft,
  repositoriesChosen,
  repositoriesSelectAll,
  shownRepositoryAccounts,
  type WorkspaceRepositoryAccount,
  workspaceRepositories,
} from "./github-repository-choice.js";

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

    const { appRequest, tokenRequest } = choice(draft);

    expect(appRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["Acme/handbook"],
      checked: true,
    });

    expect(tokenRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["birch/site"],
      added: true,
      alsoRemoved: ["acme/notes"],
    });
  });

  it("takes a token's hold too when the App's repository is unticked", () => {
    const { accounts } = choice();

    const draft = repositoriesChosen(
      [rowNamed(accounts, "Acme/relay")],
      false,
    )(NO_REPOSITORY_DRAFT);

    const { appRequest, tokenRequest } = choice(draft);

    expect(appRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["Acme/relay"],
      checked: false,
    });

    expect(tokenRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["Acme/relay"],
      added: false,
    });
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
      tokenRequest: undefined,
    });

    expect(choice(ticked, member)).toMatchObject({
      appRequest: undefined,
      tokenRequest: { repositories: ["Acme/handbook", "birch/site"], added: true },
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

    expect(choice(before, added).tokenRequest).toBeUndefined();
    expect(choice(after, added).tokenRequest).toBeUndefined();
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

    expect(choice(again, tokenSaved).tokenRequest).toEqual({
      workspaceId: "workspace",
      repositories: ["acme/notes"],
      added: true,
    });
  });
});

describe("repositoriesSelectAll", () => {
  function acmeOf(...[draft, change]: Parameters<typeof choice>) {
    const acme = choice(draft, change).accounts.find(({ login }) => login === "Acme");

    if (acme === undefined) throw new Error("No Acme.");

    return acme;
  }

  function pressed(account: WorkspaceRepositoryAccount) {
    const all = repositoriesSelectAll(account.repositories);

    if (all === undefined) throw new Error("No Select all.");

    return {
      label: all.label,
      draft: repositoriesChosen(all.repositories, all.checked)(NO_REPOSITORY_DRAFT),
    };
  }

  it("ticks the App's repositories, then unticks them, and leaves a token's alone", () => {
    const select = pressed(acmeOf());
    expect(select.label).toBe("Select all");
    expect([...select.draft]).toEqual([["acme/handbook", true]]);

    const deselect = pressed(acmeOf(select.draft));
    expect(deselect.label).toBe("Deselect all");
    expect([...deselect.draft.keys()]).toEqual(["acme/handbook", "acme/relay"]);
  });

  it("covers only the repositories a search shows", () => {
    const [found] = shownRepositoryAccounts([acmeOf()], { editing: true, query: "relay" });

    if (found === undefined) throw new Error("Nothing found.");
    const deselect = pressed(found);
    expect(deselect.label).toBe("Deselect all");
    expect([...deselect.draft]).toEqual([["acme/relay", false]]);
  });

  it("is offered over nothing locked and nothing only a token holds", () => {
    const { accounts } = choice();
    const birch = accounts.find(({ login }) => login === "birch");

    expect(repositoriesSelectAll(birch?.repositories ?? [])).toBeUndefined();
    expect(
      repositoriesSelectAll(acmeOf(NO_REPOSITORY_DRAFT, { manages: false }).repositories),
    ).toBeUndefined();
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
