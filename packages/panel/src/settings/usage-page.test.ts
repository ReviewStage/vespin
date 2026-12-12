// @vitest-environment jsdom

import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingTokensAnswer,
} from "@repo/features/billing-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { UsagePage } from "./usage-page.js";

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const MEMBERS: readonly WorkspaceMember[] = [
  {
    userId: "user-maya",
    name: "Maya Okafor",
    email: "maya@example.com",
    role: WORKSPACE_ROLE.OWNER,
  },
  {
    userId: "user-theo",
    name: "Theo Lindqvist",
    email: "theo@example.com",
    role: WORKSPACE_ROLE.MEMBER,
  },
];

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function tokensAnswer(from: string, to: string, userId: string | undefined): BillingTokensAnswer {
  const allRows: BillingTokensAnswer["rows"] = [
    {
      userId: "user-maya",
      model: "anthropic/claude-opus-5.5",
      turns: 10,
      inputTokens: 40_000,
      outputTokens: 10_000,
      cachedInputTokens: 20_000,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      listPriceMicroUsd: 1_000_000,
    },
    {
      userId: "user-theo",
      model: "openai/gpt-6-astra",
      turns: 4,
      inputTokens: 8_000,
      outputTokens: 2_000,
      cachedInputTokens: 4_000,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      listPriceMicroUsd: 200_000,
    },
  ];

  const rows = userId === undefined ? allRows : allRows.filter((row) => row.userId === userId);

  return {
    month: to.slice(0, 7),
    from,
    to,
    months: [to.slice(0, 7)],
    generatedAt: Date.parse(`${to}T12:00:00Z`),
    days: rows.map((row) => ({
      day: to,
      userId: row.userId,
      model: row.model,
      tokens: row.inputTokens + row.outputTokens,
    })),
    repositories:
      userId === "user-theo"
        ? [
            {
              repository: "acme/api",
              inputTokens: 8_000,
              outputTokens: 2_000,
              cachedInputTokens: 4_000,
            },
          ]
        : [
            {
              repository: "acme/relay",
              inputTokens: 40_000,
              outputTokens: 10_000,
              cachedInputTokens: 20_000,
            },
          ],
    sources:
      userId === "user-theo"
        ? [
            {
              source: BILLING_TOKEN_SOURCE.AUTOMATION,
              agents: 2,
              turns: 4,
              inputTokens: 8_000,
              outputTokens: 2_000,
              cachedInputTokens: 4_000,
            },
          ]
        : [
            {
              source: BILLING_TOKEN_SOURCE.INTERACTIVE,
              agents: 5,
              turns: 8,
              inputTokens: 32_000,
              outputTokens: 8_000,
              cachedInputTokens: 16_000,
            },
            {
              source: BILLING_TOKEN_SOURCE.MANAGER,
              agents: 1,
              turns: 2,
              inputTokens: 8_000,
              outputTokens: 2_000,
              cachedInputTokens: 4_000,
            },
            {
              source: BILLING_TOKEN_SOURCE.AUTOMATION,
              agents: 2,
              turns: 4,
              inputTokens: 8_000,
              outputTokens: 2_000,
              cachedInputTokens: 4_000,
            },
          ],
    agents:
      userId === "user-theo"
        ? [
            {
              agentId: "agent-theo",
              title: "Flaky export test",
              repository: "acme/api",
              userId: "user-theo",
              inputTokens: 8_000,
              outputTokens: 2_000,
              cachedInputTokens: 4_000,
            },
          ]
        : [
            {
              agentId: "agent-maya",
              title: "Reconnect backoff",
              repository: "acme/relay",
              userId: "user-maya",
              inputTokens: 40_000,
              outputTokens: 10_000,
              cachedInputTokens: 20_000,
            },
          ],
    rows,
  };
}

function activityAnswer(
  from: string,
  to: string,
  userId: string | undefined,
): BillingActivityAnswer {
  const allMembers = [
    { userId: "user-maya", agentsStarted: 12, pullRequestsMerged: 6 },
    { userId: "user-theo", agentsStarted: 3, pullRequestsMerged: 1 },
  ];

  const picked =
    userId === undefined ? undefined : allMembers.find((each) => each.userId === userId);

  return {
    month: to.slice(0, 7),
    from,
    to,
    agentsStarted: picked?.agentsStarted ?? 15,
    pullRequestsMerged: picked?.pullRequestsMerged ?? 7,
    generatedAt: Date.parse(`${to}T12:00:00Z`),
    calendar: [{ day: to, agentsStarted: picked?.agentsStarted ?? 15 }],
    members: picked === undefined ? allMembers : [picked],
    repositories:
      userId === "user-theo"
        ? [{ repository: "acme/api", agentsStarted: 3, pullRequestsMerged: 1 }]
        : [{ repository: "acme/relay", agentsStarted: 12, pullRequestsMerged: 6 }],
  };
}

function mountUsage(workspace: Workspace) {
  const asked: { kind: string; userId: string | undefined }[] = [];

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;
        asked.push({ kind: request.kind, userId });

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: tokensAnswer(from, to, userId) });
      }

      if (request.kind === ACT_KIND.WORKSPACE_BILLING_ACTIVITY) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;
        asked.push({ kind: request.kind, userId });

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: activityAnswer(from, to, userId),
        });
      }

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
    },
  });

  handState({}, { [LIVE_READ.WORKSPACE_MEMBERS]: { [ACME.id]: { rows: { members: MEMBERS } } } });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(UsagePage, { workspace }))));

  return { container, asked };
}

test("a manager filters Overview, Breakdown, and Activity by person and hides the Member tab while filtered", async () => {
  const { container, asked } = mountUsage(ACME);

  await vi.waitFor(() => {
    expect(container.textContent).toContain("60K");
    expect(container.textContent).toContain("Opus 5.5");
    expect(container.textContent).toContain("GPT 6 Astra");
  });

  const memberTab = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Member",
  );

  expect(memberTab).toBeDefined();
  act(() => memberTab?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Maya Okafor");
    expect(container.textContent).toContain("Theo Lindqvist");
  });

  const picker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Person: All members"]',
  );

  expect(picker).not.toBeNull();
  act(() => picker?.click());

  const theoOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Theo Lindqvist"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => theoOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("10K");
    expect(container.textContent).toContain("GPT 6 Astra");
    expect(container.textContent).not.toContain("Opus 5.5");
  });

  expect(
    Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Member",
    ),
  ).toBeUndefined();

  expect(
    asked.some(
      (request) =>
        request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS && request.userId === "user-theo",
    ),
  ).toBe(true);
  expect(
    asked.some(
      (request) =>
        request.kind === ACT_KIND.WORKSPACE_BILLING_ACTIVITY && request.userId === "user-theo",
    ),
  ).toBe(true);
});

test("a non-manager member sees no person filter", async () => {
  const { container } = mountUsage({ ...ACME, role: WORKSPACE_ROLE.MEMBER });

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Opus 5.5");
  });

  expect(container.querySelector('button[aria-label^="Person:"]')).toBeNull();
});

test("shows the Source breakdown tab and updates it when filtered by person", async () => {
  const { container } = mountUsage(ACME);

  await vi.waitFor(() => {
    expect(container.textContent).toContain("60K");
  });

  const sourceTab = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Source",
  );

  expect(sourceTab).toBeDefined();
  act(() => sourceTab?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Interactive");
    expect(container.textContent).toContain("Managers");
    expect(container.textContent).toContain("Automations");
    expect(container.textContent).toContain("5 agents · 8 turns");
    expect(container.textContent).toContain("1 Manager · 2 turns");
    expect(container.textContent).toContain("2 agents · 4 turns");
  });

  const picker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Person: All members"]',
  );

  act(() => picker?.click());

  const theoOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Theo Lindqvist"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => theoOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Automations");
    expect(container.textContent).not.toContain("Interactive");
    expect(container.textContent).not.toContain("Managers");
  });
});
