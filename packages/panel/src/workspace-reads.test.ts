// @vitest-environment jsdom

import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostReads } from "@repo/host/app-state";
import type { LiveReadEvent } from "@repo/host/contract";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { PersonPage } from "./desktop/person-page.js";
import { CloudRepositoryPage } from "./settings/cloud-setup-sections.js";
import { EnvironmentVariablesSection } from "./settings/environment-variables-section.js";
import { WorkspaceConnectionGroup } from "./settings/workspace-integrations.js";
import { WorkspacePage } from "./settings/workspace-page.js";
import { useTokenRepositories } from "./settings/workspace-token-repositories.js";
import { fakeActPort, fakeAppBridge } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";
import { liveStreams } from "./testing/live-streams.js";
import { tasksControl } from "./testing/tasks-control.js";
import { windowRouter } from "./testing/window-router.js";
import { useSandboxSize } from "./workspace-sandbox-size.js";

const WORKSPACE: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const DANA = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const DANA_REF = { userId: DANA.id, name: DANA.name };

const REPOSITORY = "acme/relay";

const IN_WORKSPACE = { workspaceId: WORKSPACE.id };

function workspacePage() {
  return createElement(WorkspacePage, {
    control: {
      workspaces: [WORKSPACE],
      workspaceId: WORKSPACE.id,
      onLeft: () => undefined,
      listFailed: false,
      onRetryList: () => undefined,
    },
    readerId: DANA.id,
  });
}

function personPage() {
  return windowRouter().provide(
    createElement(PersonPage, {
      tasks: tasksControl({ me: DANA.id, workspace: WORKSPACE, workspaces: [WORKSPACE] }),
      userId: DANA.id,
      name: DANA.name,
    }),
  );
}

function TokenRepositories() {
  const { listed } = useTokenRepositories(WORKSPACE.id);

  return listed.map(({ fullName }) => fullName).join();
}

function SandboxSize() {
  const { vcpus } = useSandboxSize(WORKSPACE.id);

  return vcpus === undefined ? null : `${vcpus} vCPUs`;
}

type Rows<Read extends keyof AppHostReads> = AppHostReads[Read];

const memberRows = (name: string): Rows<typeof LIVE_READ.WORKSPACE_MEMBERS> => ({
  members: [
    {
      userId: "user-raj",
      name,
      email: "raj@example.com",
      role: WORKSPACE_ROLE.MEMBER,
    },
  ],
});

const invitationRows = (email: string): Rows<typeof LIVE_READ.WORKSPACE_INVITATIONS> => [
  {
    id: "invitation-1",
    email,
    role: WORKSPACE_ROLE.MEMBER,
    expiresAt: "2030-01-01T00:00:00.000Z",
    acceptUrl: "https://example.test/invite",
  },
];

const integrationRows = (account: string): Rows<typeof LIVE_READ.WORKSPACE_INTEGRATIONS> => ({
  slack: { configured: false },
  sentry: { configured: true, installations: [{ installationId: "sentry-1", account }] },
  linear: { configured: false, organizations: [] },
});

const variableRows = (name: string): Rows<typeof LIVE_READ.WORKSPACE_ENVIRONMENT> => [
  { name, secret: true, createdAt: 1, updatedAt: 1, createdBy: DANA_REF, updatedBy: DANA_REF },
];

const setupRows = (name: string): Rows<typeof LIVE_READ.WORKSPACE_SANDBOX_SETUP> => ({
  install: null,
  setups: [],
  archives: [],
  runActions: [
    {
      repository: REPOSITORY,
      actions: [{ id: "action-1", label: name, command: "pnpm dev" }],
      updatedAt: 1,
    },
  ],
});

const tokenRows = (fullName: string): Rows<typeof LIVE_READ.TOKEN_REPOSITORIES> => [
  { fullName, addedBy: DANA.name, addedAt: 1, removable: true },
];

const machineRows = (name: string): Rows<typeof LIVE_READ.PERSON_MACHINES> => [
  { id: "machine-1", name, platform: DEVICE_PLATFORM.DARWIN, userId: DANA.id, online: true },
];

const READS = [
  {
    kind: ACT_KIND.WORKSPACE_MEMBERS_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.WORKSPACE_MEMBERS,
    view: workspacePage,
    first: { rows: memberRows("Raj"), says: "Raj" },
    next: { rows: memberRows("Priya"), says: "Priya" },
  },
  {
    kind: ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.WORKSPACE_INVITATIONS,
    view: workspacePage,
    first: { rows: invitationRows("sam@example.com"), says: "sam@example.com" },
    next: { rows: invitationRows("lee@example.com"), says: "lee@example.com" },
  },
  {
    kind: ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.WORKSPACE_INTEGRATIONS,
    view: () =>
      createElement(WorkspaceConnectionGroup, {
        workspace: WORKSPACE,
        provider: INTEGRATION_PROVIDER.SENTRY,
      }),
    first: { rows: integrationRows("acme-errors"), says: "acme-errors" },
    next: { rows: integrationRows("acme-crashes"), says: "acme-crashes" },
  },
  {
    kind: ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.WORKSPACE_ENVIRONMENT,
    view: () =>
      createElement(EnvironmentVariablesSection, { workspace: WORKSPACE, readerId: DANA.id }),
    first: { rows: variableRows("DATABASE_URL"), says: "DATABASE_URL" },
    next: { rows: variableRows("REDIS_URL"), says: "REDIS_URL" },
  },
  {
    kind: ACT_KIND.WORKSPACE_SANDBOX_SETUP_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.WORKSPACE_SANDBOX_SETUP,
    view: () =>
      createElement(CloudRepositoryPage, { workspace: WORKSPACE, repository: REPOSITORY }),
    first: { rows: setupRows("Dev server"), says: "Dev server" },
    next: { rows: setupRows("Storybook"), says: "Storybook" },
  },
  {
    kind: ACT_KIND.WORKSPACE_SANDBOX_SIZE_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.WORKSPACE_SANDBOX_SIZE,
    view: () => createElement(SandboxSize),
    first: { rows: { vcpus: 2 }, says: "2 vCPUs" },
    next: { rows: { vcpus: 8 }, says: "8 vCPUs" },
  },
  {
    kind: ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW,
    asked: IN_WORKSPACE,
    slice: LIVE_READ.TOKEN_REPOSITORIES,
    view: () => createElement(TokenRepositories),
    first: { rows: tokenRows("acme/relay"), says: "acme/relay" },
    next: { rows: tokenRows("acme/web"), says: "acme/web" },
  },
  {
    kind: ACT_KIND.WORKSPACE_PERSON_MACHINES_FOLLOW,
    asked: { ...IN_WORKSPACE, userId: DANA.id },
    slice: LIVE_READ.PERSON_MACHINES,
    view: personPage,
    first: { rows: machineRows("Studio"), says: "Studio" },
    next: { rows: machineRows("Laptop"), says: "Laptop" },
  },
] as const;

type AskedKey = (typeof READS)[number]["asked"];

test.each(READS)(
  "$slice draws each answer the host streams, with no app state write, and lets its follow go",
  async ({ kind, asked, slice, view, first, next }) => {
    const { open, follow } = liveStreams<typeof kind>();
    const opened = vi.fn<(key: AskedKey) => void>();
    fakeAppBridge({});
    fakeActPort({
      [kind]: (key: AskedKey) => {
        opened(key);

        return Promise.resolve(follow());
      },
    });
    writeAppState(signedInAs(DANA));

    const page = document.body.appendChild(document.createElement("div"));
    const root = createRoot(page);
    onTestFinished(() => {
      act(() => root.unmount());
      page.remove();
    });

    await act(async () => root.render(withQueryClient(view())));
    await vi.waitFor(() => expect(open.size).toBe(1));
    expect(opened).toHaveBeenCalledExactlyOnceWith(asked);
    expect(page.textContent).not.toContain(first.says);

    const stream = (event: LiveReadEvent) =>
      act(async () => {
        for (const tell of open) await tell(event);
      });

    await stream({ slice, read: { rows: first.rows } });
    await vi.waitFor(() => expect(page.textContent).toContain(first.says));

    await stream({ slice, read: { rows: next.rows } });
    await vi.waitFor(() => expect(page.textContent).toContain(next.says));
    expect(page.textContent).not.toContain(first.says);

    act(() => root.unmount());
    await vi.waitFor(() => expect(open.size).toBe(0));
  },
);
