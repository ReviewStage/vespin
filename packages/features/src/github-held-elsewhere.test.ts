import { expect, it } from "vitest";
import {
  githubApprovalPending,
  githubHeldElsewhere,
  githubMoveHere,
  githubMoveQuestion,
} from "./github-held-elsewhere.js";
import { WORKSPACE_ROLE, type Workspace } from "./workspace-wire.js";

function workspace(
  id: string,
  name: string,
  github: Pick<Workspace, "github" | "githubInstallations">,
  role: Workspace["role"] = WORKSPACE_ROLE.MEMBER,
): Workspace {
  return { id, name, role, ...github };
}

it("names every other workspace with an active GitHub account, leaving out the one set up and those whose accounts are gone", () => {
  const workspaces = [
    workspace("personal", "Sam Rivers", {
      github: { login: "sam-rivers", active: true },
      githubInstallations: [{ installationId: 1, login: "sam-rivers", active: true }],
    }),
    workspace("acme", "Acme", {
      github: { login: "acme-org", active: true },
      githubInstallations: [
        { installationId: 2, login: "acme-org", active: true },
        { installationId: 3, login: "acme-old", active: false },
        { installationId: 4, login: "acme-labs", active: true },
      ],
    }),
    workspace("suspended", "Globex", {
      github: { login: "globex", active: false },
      githubInstallations: [{ installationId: 5, login: "globex", active: false }],
    }),
    workspace("none", "Initech", { github: null, githubInstallations: [] }),
    workspace("older", "Umbrella", { github: { login: "umbrella-co", active: true } }),
  ];

  expect(githubHeldElsewhere(workspaces, "personal")).toEqual([
    { workspaceId: "acme", name: "Acme", logins: ["acme-org", "acme-labs"], canMove: false },
    { workspaceId: "older", name: "Umbrella", logins: ["umbrella-co"], canMove: false },
  ]);
});

it("offers to move only when the member manages both the source and target workspaces", () => {
  const active = {
    github: { login: "acme-org", active: true },
    githubInstallations: [{ installationId: 1, login: "acme-org", active: true }],
  };

  const empty = { github: null, githubInstallations: [] };

  const workspaces = [
    workspace("target-owned", "Team", empty, WORKSPACE_ROLE.OWNER),
    workspace("target-member", "Read Only", empty, WORKSPACE_ROLE.MEMBER),
    workspace("source-admin", "Personal", active, WORKSPACE_ROLE.ADMIN),
    workspace("source-member", "Shared", active, WORKSPACE_ROLE.MEMBER),
  ];

  expect(githubHeldElsewhere(workspaces, "target-owned")).toEqual([
    { workspaceId: "source-admin", name: "Personal", logins: ["acme-org"], canMove: true },
    { workspaceId: "source-member", name: "Shared", logins: ["acme-org"], canMove: false },
  ]);

  expect(githubHeldElsewhere(workspaces, "target-member")).toEqual([
    { workspaceId: "source-admin", name: "Personal", logins: ["acme-org"], canMove: false },
    { workspaceId: "source-member", name: "Shared", logins: ["acme-org"], canMove: false },
  ]);
});

it("waits on a GitHub approval only while one is requested and no account is active", () => {
  const requested = { githubApprovalRequestedAt: 1 };
  const active = { github: { login: "acme-org", active: true } };
  const suspended = { github: { login: "acme-org", active: false } };

  expect(githubApprovalPending({ github: null })).toBe(false);
  expect(githubApprovalPending({ github: null, ...requested })).toBe(true);
  expect(githubApprovalPending({ ...suspended, ...requested })).toBe(true);
  expect(githubApprovalPending({ ...active, ...requested })).toBe(false);
});

it("offers a move by the account's name and the workspace it leaves", () => {
  const held = { workspaceId: "source", name: "Personal", logins: ["acme-org"], canMove: true };

  expect(githubMoveHere(held)).toEqual({ label: "Move acme-org here", detail: "From Personal" });
  expect(githubMoveQuestion(held, "Team")).toEqual({
    title: "Move acme-org to Team?",
    body: "Its repositories and webhooks move from Personal.",
    verb: "Move",
  });
});
