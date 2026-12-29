import { describe, expect, it } from "vitest";
import type { GitHubRepository } from "./github-repositories-wire.js";
import {
  NO_REPOSITORY_DRAFT,
  ownedBy,
  REPOSITORY_CHOICE_WORDS,
  repositoryChoice,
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

describe("ownedBy", () => {
  it("lists one account's repositories, ticked or not, and no other account's", () => {
    const { app } = repositoryChoice({
      workspaceId: "workspace",
      answer: {
        installed: true,
        repositories: [repository("Acme", "relay"), repository("acme-labs", "ledger")],
        unchecked: [repository("Acme", "handbook")],
        installationUrl: "https://github.com/apps/vespin/installations/new",
      },
      tokenListed: [],
      appDraft: NO_REPOSITORY_DRAFT,
      tokenDraft: NO_REPOSITORY_DRAFT,
    });

    const { rows, checked } = ownedBy(app, "acme");

    expect(rows.map(({ fullName }) => fullName)).toEqual(["Acme/handbook", "Acme/relay"]);
    expect(checked).toEqual(["Acme/relay"]);
  });

  it("lists what a token can add beside what is added, and locks a teammate's", () => {
    const { token } = repositoryChoice({
      workspaceId: "workspace",
      answer: {
        installed: true,
        repositories: [],
        addable: [repository("Acme", "dotfiles"), repository("acme-labs", "ledger")],
        installationUrl: "https://github.com/apps/vespin/installations/new",
      },
      tokenListed: [
        { fullName: "Acme/scripts", addedBy: "Ada", addedAt: 1, removable: true },
        { fullName: "Acme/notes", addedBy: "Grace", addedAt: 1, removable: false },
      ],
      appDraft: NO_REPOSITORY_DRAFT,
      tokenDraft: NO_REPOSITORY_DRAFT,
    });

    const { rows, checked } = ownedBy(token, "acme");

    expect(rows.map(({ fullName, disabled }) => [fullName, disabled])).toEqual([
      ["Acme/dotfiles", undefined],
      ["Acme/scripts", undefined],
      ["Acme/notes", REPOSITORY_CHOICE_WORDS.NOT_YOURS],
    ]);

    expect(checked).toEqual(["Acme/scripts", "Acme/notes"]);
  });
});
