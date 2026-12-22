import { expect, it } from "vitest";
import { githubApprovalPending, githubHeldElsewhere } from "./github-held-elsewhere.js";
import { WORKSPACE_ROLE, type Workspace } from "./workspace-wire.js";

function workspace(
  id: string,
  name: string,
  github: Pick<Workspace, "github" | "githubInstallations">,
): Workspace {
  return { id, name, role: WORKSPACE_ROLE.MEMBER, ...github };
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
    { workspaceId: "acme", name: "Acme", logins: ["acme-org", "acme-labs"] },
    { workspaceId: "older", name: "Umbrella", logins: ["umbrella-co"] },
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
