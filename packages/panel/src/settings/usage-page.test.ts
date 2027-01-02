// @vitest-environment jsdom

import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingTokensAnswer,
  PRIVATE_WORK,
} from "@repo/features/billing-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { catalogIdOf, providerOf } from "@repo/features/model-label";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, type ReactElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { RoutedExitsProvider, useSettingsUsageStore } from "../places/routed-exits.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState, stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { formatHoursTick, formatSandboxHours, formatUsdTick } from "./usage-format.js";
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
  {
    userId: "user-priya",
    name: "Priya Raman",
    email: "priya@example.com",
    role: WORKSPACE_ROLE.MEMBER,
  },
];

const LISTED_ACME = {
  tasks: { ...stateWith({}, {}).tasks, workspaces: [ACME], workspacesStatus: TASKS_READ.READY },
  [LIVE_READ.WORKSPACE_MEMBERS]: { [ACME.id]: { rows: { members: MEMBERS } } },
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function wordsRead(container: HTMLElement): string {
  const copy = document.createElement("div");
  copy.innerHTML = container.innerHTML;

  for (const drawn of copy.querySelectorAll('[aria-hidden="true"]')) drawn.remove();

  return copy.textContent;
}

function workspaceGroup(container: HTMLElement): Element | undefined {
  return [...container.querySelectorAll("section.ui-settings-group")].find(
    (group) => group.querySelector("h2")?.textContent === "Workspace",
  );
}

function tokensAnswer(
  from: string,
  to: string,
  userId: string | undefined,
  provider?: ModelProvider | undefined,
): BillingTokensAnswer {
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

  const rows = allRows.filter(
    (row) =>
      (userId === undefined || row.userId === userId) &&
      (provider === undefined ||
        (row.model !== null && providerOf(catalogIdOf(row.model)) === provider)),
  );

  const empty = rows.length === 0;
  const onlyTheo = !empty && rows.every((row) => row.userId === "user-theo");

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
    sandboxDays: empty
      ? []
      : userId === "user-theo"
        ? [
            {
              day: to,
              userId: "user-theo",
              source: BILLING_TOKEN_SOURCE.AUTOMATION,
              billedMinutes: 90,
            },
          ]
        : [
            {
              day: to,
              userId: "user-maya",
              source: BILLING_TOKEN_SOURCE.INTERACTIVE,
              billedMinutes: 150,
            },
            {
              day: to,
              userId: "user-maya",
              source: BILLING_TOKEN_SOURCE.MANAGER,
              billedMinutes: 60,
            },
            ...(userId === undefined
              ? [
                  {
                    day: to,
                    userId: "user-theo",
                    source: BILLING_TOKEN_SOURCE.AUTOMATION,
                    billedMinutes: 90,
                  },
                ]
              : []),
          ],
    repositories: empty
      ? []
      : onlyTheo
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
    sources: empty
      ? []
      : onlyTheo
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
    agents: empty
      ? []
      : onlyTheo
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

  const empty = userId !== undefined && picked === undefined;

  return {
    month: to.slice(0, 7),
    from,
    to,
    agentsStarted: empty ? 0 : (picked?.agentsStarted ?? 15),
    pullRequestsMerged: empty ? 0 : (picked?.pullRequestsMerged ?? 7),
    generatedAt: Date.parse(`${to}T12:00:00Z`),
    calendar: [{ day: to, agentsStarted: empty ? 0 : (picked?.agentsStarted ?? 15) }],
    members: userId === undefined ? allMembers : picked === undefined ? [] : [picked],
    repositories: empty
      ? []
      : userId === "user-theo"
        ? [{ repository: "acme/api", agentsStarted: 3, pullRequestsMerged: 1 }]
        : [{ repository: "acme/relay", agentsStarted: 12, pullRequestsMerged: 6 }],
  };
}

function mountUsage(
  workspace: Workspace,
  shown: (
    answer: BillingTokensAnswer,
    includeAgents: boolean,
    managerAgentId: string | undefined,
  ) => BillingTokensAnswer = (answer) => answer,
  page: ReactElement = createElement(UsagePage, { workspace }),
) {
  const asked: {
    kind: string;
    userId: string | undefined;
    managerAgentId?: string | undefined;
    includeAgents?: boolean | undefined;
    provider?: ModelProvider | undefined;
    from?: string | undefined;
    to?: string | undefined;
    timeZone?: string | undefined;
  }[] = [];

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS) {
        const { from = "2026-11-01", to = "2026-11-30", userId, provider } = request.payload;
        const { timeZone, managerAgentId, includeAgents } = request.payload;
        asked.push({
          kind: request.kind,
          userId,
          managerAgentId,
          includeAgents,
          provider,
          from,
          to,
          timeZone,
        });

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: shown(
            tokensAnswer(from, to, userId, provider),
            includeAgents ?? true,
            managerAgentId,
          ),
        });
      }

      if (request.kind === ACT_KIND.WORKSPACE_BILLING_ACTIVITY) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;
        const { timeZone, managerAgentId } = request.payload;
        asked.push({ kind: request.kind, userId, managerAgentId, timeZone });

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: activityAnswer(from, to, userId),
        });
      }

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
    },
  });

  handState({}, LISTED_ACME);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(page)));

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

test("asks for the last 30 days as the reader's own time zone counts them", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-01T02:00:00.000Z"), toFake: ["Date"] });
  vi.stubEnv("TZ", "America/New_York");
  const { container, asked } = mountUsage(ACME);

  await vi.waitFor(() => expect(container.textContent).toContain("60K"));

  expect(asked).toContainEqual(
    expect.objectContaining({
      kind: ACT_KIND.WORKSPACE_BILLING_TOKENS,
      from: "2026-11-01",
      to: "2026-11-30",
    }),
  );
  expect(new Set(asked.map((request) => request.timeZone))).toEqual(new Set(["America/New_York"]));
});

test("a non-manager member sees the provider filter but no person filter", async () => {
  const { container } = mountUsage({ ...ACME, role: WORKSPACE_ROLE.MEMBER });

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Opus 5.5");
  });

  expect(container.querySelector('button[aria-label^="Person:"]')).toBeNull();
  expect(container.querySelector('button[aria-label="Provider: All providers"]')).not.toBeNull();
});

test("filters Overview, caption, and Breakdown by provider and resets empty filtered states", async () => {
  const { container, asked } = mountUsage(ACME);

  await vi.waitFor(() => {
    expect(container.textContent).toContain("60K");
    expect(container.textContent).toContain("Opus 5.5");
    expect(container.textContent).toContain("GPT 6 Astra");
  });

  const providerPicker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Provider: All providers"]',
  );

  expect(providerPicker).not.toBeNull();
  act(() => providerPicker?.click());

  const openaiOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("OpenAI"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => openaiOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("10K");
    expect(container.querySelector('button[aria-label="Provider: OpenAI"]')).not.toBeNull();
    expect(container.textContent).toContain("· all providers");
    expect(container.textContent).toContain("GPT 6 Astra");
    expect(container.textContent).not.toContain("Opus 5.5");
  });

  expect(
    asked.some(
      (request) =>
        request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS &&
        request.provider === MODEL_PROVIDER.OPENAI,
    ),
  ).toBe(true);

  const memberTab = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Member",
  );

  expect(memberTab).toBeDefined();
  act(() => memberTab?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Theo Lindqvist");
    expect(container.textContent).not.toContain("Maya Okafor");
  });

  const openaiPicker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Provider: OpenAI"]',
  );

  act(() => openaiPicker?.click());

  const googleOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Google"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => googleOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("No Google usage in these days");
  });

  const resetButton = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Show all providers",
  );

  expect(resetButton).toBeDefined();
  act(() => resetButton?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("60K");
    expect(container.textContent).toContain("Maya Okafor");
  });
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

test("private work reads as plain text under its payer in Agent and Repository, with no link, mark, or name of its own", async () => {
  const counts = { inputTokens: 8_000, outputTokens: 2_000, cachedInputTokens: 4_000 };

  const { container } = mountUsage(ACME, (answer) => ({
    ...answer,
    repositories: [
      ...answer.repositories,
      { repository: "acme/secret", privateWork: true, ...counts },
    ],
    agents: [
      ...answer.agents,
      {
        agentId: "private-work:user-theo",
        title: "Secret launch",
        repository: null,
        privateWork: true,
        userId: "user-theo",
        ...counts,
      },
    ],
  }));

  const pressTab = async (name: string) => {
    const tab = await vi.waitFor(() => {
      const found = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === name,
      );

      expect(found).toBeDefined();

      return found;
    });

    act(() => tab?.click());
  };

  const privateRow = () =>
    vi.waitFor(() => {
      const label = [...container.querySelectorAll<HTMLElement>(".ph-mask")].find(
        (each) => each.textContent === PRIVATE_WORK,
      );

      const row = label?.closest<HTMLElement>(".ui-settings-row");
      expect(row).toBeTruthy();

      return row;
    });

  await pressTab("Agent");
  const agent = await privateRow();
  expect(agent?.textContent).toContain("Theo Lindqvist · 50% cached");
  expect(agent?.textContent).not.toContain("No repository");
  expect(agent?.querySelector("a, button")).toBeNull();
  expect(container.innerHTML).not.toMatch(/private-work:|Secret launch/);

  await pressTab("Repository");
  const repository = await privateRow();
  expect(repository?.querySelector("a, button, img")).toBeNull();
  expect(repository?.querySelector(".lucide-lock")).not.toBeNull();
  expect(container.innerHTML).not.toContain("acme/secret");
});

const RELEASES = "11111111-2222-4333-8444-555555555555";

function withManagers(answer: BillingTokensAnswer): BillingTokensAnswer {
  const counts = { inputTokens: 24_000, outputTokens: 6_000, cachedInputTokens: 12_000 };

  return {
    ...answer,
    managers: [
      {
        agentId: RELEASES,
        title: "Release manager",
        userId: "user-maya",
        agents: 4,
        ...counts,
        unpricedTokens: 5_000,
        listPriceMicroUsd: 600_000,
      },
      {
        agentId: "private-work:user-theo",
        title: "Secret launch",
        privateWork: true,
        userId: "user-theo",
        agents: 2,
        ...counts,
        unpricedTokens: 30_000,
        listPriceMicroUsd: null,
      },
    ],
  };
}

function buttonNamed(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((each) => each.textContent === name);
}

test("lists usage per manager, keeping private work unnamed, and filters every section by one", async () => {
  const { container, asked } = mountUsage(ACME, withManagers);

  await vi.waitFor(() => expect(buttonNamed(container, "Manager")).toBeDefined());
  act(() => buttonNamed(container, "Manager")?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("4 agents · 50% cached · 5K unpriced");
    expect(container.textContent).toContain("~$0.60");
    expect(container.textContent).toContain(PRIVATE_WORK);
    expect(container.textContent).toContain(
      "2 agents · Theo Lindqvist · 50% cached · 30K unpriced",
    );
  });
  expect(container.innerHTML).not.toMatch(/private-work:|Secret launch/);

  act(() =>
    container.querySelector<HTMLElement>('button[aria-label="Manager: All managers"]')?.click(),
  );

  const option = await vi.waitFor(() => {
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((each) => each.textContent)).toEqual(["All managers", "Release manager"]);

    return options[1];
  });

  act(() => option?.click());

  await vi.waitFor(() => {
    expect(container.querySelector('button[aria-label="Manager: Release manager"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Cloud sandbox hours");
    expect(buttonNamed(container, "Manager")).toBeUndefined();
  });

  for (const kind of [ACT_KIND.WORKSPACE_BILLING_TOKENS, ACT_KIND.WORKSPACE_BILLING_ACTIVITY]) {
    expect(asked).toContainEqual(expect.objectContaining({ kind, managerAgentId: RELEASES }));
  }
});

function includeAgentsSwitch(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[role="switch"][aria-label="Include agents"]');
}

function withChatsOnly(
  answer: BillingTokensAnswer,
  includeAgents: boolean,
  managerAgentId?: string,
): BillingTokensAnswer {
  const managed = withManagers(answer);

  if (includeAgents) return managed;

  const chat = { inputTokens: 6_000, outputTokens: 0, cachedInputTokens: 3_000 };

  return {
    ...managed,
    ...(managerAgentId === undefined
      ? undefined
      : {
          rows: answer.rows
            .slice(0, 1)
            .map((row) => ({ ...row, ...chat, listPriceMicroUsd: 60_000 })),
          days: answer.days.slice(0, 1).map((row) => ({ ...row, tokens: 6_000 })),
        }),
    managers: (managed.managers ?? []).map((row) => ({
      ...row,
      agents: 1,
      ...chat,
    })),
  };
}

test("Include agents shows on the Manager tab, starts on, and off counts each manager's chat only there", async () => {
  const { container, asked } = mountUsage(ACME, withChatsOnly);

  await vi.waitFor(() => expect(buttonNamed(container, "Manager")).toBeDefined());
  expect(includeAgentsSwitch(container)).toBeNull();
  act(() => buttonNamed(container, "Manager")?.click());

  await vi.waitFor(() => expect(container.textContent).toContain("30K · 50%"));
  expect(includeAgentsSwitch(container)?.getAttribute("aria-checked")).toBe("true");
  expect(container.textContent).toContain("Counts each manager's chat and the agents it started.");
  expect(asked.some((each) => each.includeAgents !== undefined)).toBe(false);

  act(() => includeAgentsSwitch(container)?.click());

  await vi.waitFor(() => expect(container.textContent).toContain("6K · 10%"));
  expect(includeAgentsSwitch(container)?.getAttribute("aria-checked")).toBe("false");
  expect(container.textContent).toContain("Counts each manager's chat only.");
  expect(container.textContent).not.toContain("1 agent ·");
  expect(container.textContent).toContain("60K");
  expect(container.textContent).toContain("Coding agents started");
});

test("manager rows read for other days than the page's total are not drawn against it", async () => {
  const { container, asked } = mountUsage(ACME, (answer, includeAgents) => ({
    ...withChatsOnly(answer, includeAgents),
    ...(includeAgents ? undefined : { from: "2026-01-01" }),
  }));

  await vi.waitFor(() => expect(buttonNamed(container, "Manager")).toBeDefined());
  act(() => buttonNamed(container, "Manager")?.click());
  await vi.waitFor(() => expect(container.textContent).toContain("30K · 50%"));

  act(() => includeAgentsSwitch(container)?.click());
  await vi.waitFor(() => expect(asked.some((each) => each.includeAgents === false)).toBe(true));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  expect(container.textContent).toContain("Counts each manager's chat only.");
  expect(container.textContent).not.toContain("6K · 10%");
});

test("Include agents off under one manager counts its chat alone and drops what only agents do", async () => {
  const linked = createElement(
    RoutedExitsProvider,
    null,
    createElement(LinkedUsage, { workspaceId: ACME.id }),
  );

  const { container, asked } = mountUsage(ACME, withChatsOnly, linked);

  await vi.waitFor(() => {
    expect(includeAgentsSwitch(container)?.getAttribute("aria-checked")).toBe("true");
    expect(container.textContent).toContain("Coding agents started");
    expect(container.textContent).toContain("Activity");
  });
  expect(container.textContent).toContain("Counts this manager's chat and the agents it started.");
  expect(container.textContent).toContain("~$1.20");
  expect(container.textContent).toContain("GPT 6 Astra");

  const before = asked.length;
  act(() => includeAgentsSwitch(container)?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Counts this manager's chat only.");
    expect(container.textContent).toContain("3K of 6K input tokens");
    expect(container.textContent).toContain("~$0.06");
    expect(container.textContent).not.toMatch(/~\$1\.20|GPT 6 Astra/);
    expect(container.textContent).not.toMatch(
      /Coding agents started|Pull requests merged|Activity/,
    );
  });

  expect(asked).toContainEqual(
    expect.objectContaining({
      kind: ACT_KIND.WORKSPACE_BILLING_TOKENS,
      managerAgentId: RELEASES,
      includeAgents: false,
    }),
  );
  expect(asked.slice(before).map((each) => each.kind)).not.toContain(
    ACT_KIND.WORKSPACE_BILLING_ACTIVITY,
  );
});

function LinkedUsage({ workspaceId }: { workspaceId: string }): ReactElement {
  const store = useSettingsUsageStore();

  useEffect(() => {
    const manager = { agentId: RELEASES, title: "Release manager" };
    store.setState(() => ({ asks: 1, at: { workspaceId, manager, ask: 1 } }));
  }, [store, workspaceId]);

  return createElement(UsagePage, { workspace: ACME });
}

test("offers no Manager tab when no manager used tokens", async () => {
  const { container } = mountUsage(ACME, (input) => ({ ...withManagers(input), managers: [] }));

  await vi.waitFor(() => expect(buttonNamed(container, "Agent")).toBeDefined());
  expect(buttonNamed(container, "Manager")).toBeUndefined();
});

test("a link to a manager's usage opens filtered to it, only in that manager's workspace", async () => {
  const linkedTo = (workspaceId: string) =>
    createElement(RoutedExitsProvider, null, createElement(LinkedUsage, { workspaceId }));

  const here = mountUsage(ACME, withManagers, linkedTo(ACME.id));

  await vi.waitFor(() =>
    expect(
      here.container.querySelector('button[aria-label="Manager: Release manager"]'),
    ).not.toBeNull(),
  );

  const elsewhere = mountUsage(ACME, withManagers, linkedTo("workspace-other"));

  await vi.waitFor(() =>
    expect(
      elsewhere.container.querySelector('button[aria-label="Manager: All managers"]'),
    ).not.toBeNull(),
  );
  expect(elsewhere.asked.some((each) => each.managerAgentId !== undefined)).toBe(false);
});

test("shows Est. API value in Overview, Daily usage toggle, and Breakdown rows", async () => {
  const { container } = mountUsage(ACME);

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Est. API value");
    expect(container.textContent).toContain("~$1.20");
    expect(
      container.querySelector('[title="Public API list rates · not billed by Vespin"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain("Daily usage");
    expect(container.textContent).toContain("Breakdown");
    expect(container.textContent).toContain("10 turns · 50% cached");
    expect(container.textContent).toContain("~$1.00");
    expect(container.textContent).toContain("~$0.20");
  });

  const apiValueToggle = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Est. API value",
  );

  expect(apiValueToggle).toBeDefined();
  act(() => apiValueToggle?.click());

  const memberTab = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Member",
  );

  act(() => memberTab?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("12 agents · 6 merged · 50% cached");
    expect(container.textContent).toContain("~$1.00");
  });
});

test("shows filtered empty state with one-click reset when a person has no usage", async () => {
  const { container } = mountUsage(ACME);

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Opus 5.5");
  });

  const picker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Person: All members"]',
  );

  act(() => picker?.click());

  const priyaOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Priya Raman"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => priyaOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("No usage for Priya Raman in these days");
  });

  const resetButton = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Show everyone",
  );

  expect(resetButton).toBeDefined();
  act(() => resetButton?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Opus 5.5");
    expect(container.textContent).toContain("~$1.20");
  });
});

test("formats zero-baseline Est. API value trends in dollars, not microdollars", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-30T12:00:00.000Z"), toFake: ["Date"] });

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;
        const current = tokensAnswer(from, to, userId);

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: {
            ...current,
            months: ["2026-01", to.slice(0, 7)],
            rows: from < "2026-11-01" ? [] : current.rows,
            days: from < "2026-11-01" ? [] : current.days,
            sandboxDays: from < "2026-11-01" ? [] : current.sandboxDays,
          },
        });
      }

      if (request.kind === ACT_KIND.WORKSPACE_BILLING_ACTIVITY) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: activityAnswer(from, to, userId),
        });
      }

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
    },
  });

  handState({}, LISTED_ACME);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(UsagePage, { workspace: ACME }))));

  await vi.waitFor(() => {
    expect(container.textContent).toContain("~$1.20");
    expect(wordsRead(container)).toContain("+$1.20 vs 30 days before");
    expect(container.textContent).toContain("5 h");
    expect(wordsRead(container)).toContain("+5 h vs 30 days before");
  });

  expect(container.textContent).not.toContain("1,200,000");
  expect(wordsRead(container)).not.toContain("+300 vs");
});

test("switching between members holds the last figures, busy, and flashes no false empty state while loading", async () => {
  let answerTheo: () => void = () => undefined;
  let theoAsked = false;

  const theoHeld = new Promise<void>((resolve) => {
    answerTheo = resolve;
  });

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;

        const answer = { status: FAKE_ANSWER.DONE, value: tokensAnswer(from, to, userId) } as const;

        if (userId === "user-theo") {
          theoAsked = true;

          return theoHeld.then(() => answer);
        }

        return Promise.resolve(answer);
      }

      if (request.kind === ACT_KIND.WORKSPACE_BILLING_ACTIVITY) {
        const { from = "2026-11-01", to = "2026-11-30", userId } = request.payload;

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: activityAnswer(from, to, userId),
        });
      }

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
    },
  });

  handState({}, LISTED_ACME);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(UsagePage, { workspace: ACME }))));

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Opus 5.5");
  });

  const picker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Person: All members"]',
  );

  act(() => picker?.click());

  const mayaOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Maya Okafor"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => mayaOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("50K");
    expect(container.textContent).toContain("3.5 h");
  });

  const mayaPicker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Person: Maya Okafor"]',
  );

  act(() => mayaPicker?.click());

  const theoOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Theo Lindqvist"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => theoOption?.click());

  await vi.waitFor(() => {
    expect(theoAsked).toBe(true);
  });

  expect(container.textContent).not.toContain("No usage for Theo Lindqvist");
  expect(workspaceGroup(container)?.querySelector('[aria-busy="true"]')?.textContent).toContain(
    "50K",
  );

  act(() => answerTheo());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("GPT 6 Astra");
    expect(workspaceGroup(container)?.querySelector('[aria-busy="true"]')).toBeNull();
  });
  expect(container.textContent).toContain("10K");
  expect(container.textContent).not.toContain("50K");
});

test("formatUsdTick distinguishes cent-scale values from zero", () => {
  expect(formatUsdTick(0)).toBe("$0");
  expect(formatUsdTick(0.001)).toBe("<$0.01");
  expect(formatUsdTick(0.02)).toBe("~$0.02");
  expect(formatUsdTick(0.5)).toBe("~$0.50");
  expect(formatUsdTick(2)).toBe("~$2");
  expect(formatUsdTick(1500)).toBe("~$1.5K");
});

test("shows Cloud sandbox hours in Overview and Sandbox hrs in Daily usage, respecting person filter", async () => {
  const { container } = mountUsage(ACME);

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Cloud sandbox hours");
    expect(container.textContent).toContain("5 h");
    expect(
      container.querySelector('[title="Billed at cost in Settings › Billing"]'),
    ).not.toBeNull();
  });

  const sandboxToggle = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Sandbox hrs",
  );

  expect(sandboxToggle).toBeDefined();
  act(() => sandboxToggle?.click());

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
    expect(container.textContent).toContain("1.5 h");
  });

  const theoPicker = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Person: Theo Lindqvist"]',
  );

  act(() => theoPicker?.click());

  const priyaOption = await vi.waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (option) => option.textContent?.includes("Priya Raman"),
    );

    expect(found).toBeDefined();

    return found;
  });

  act(() => priyaOption?.click());

  await vi.waitFor(() => {
    expect(container.textContent).toContain("0 h");
    expect(container.textContent).toContain("No cloud sandbox hours for Priya Raman in these days");
  });
});

test("formatSandboxHours and formatHoursTick format zero, sub-tenth, decimal, and large hours", () => {
  expect(formatSandboxHours(undefined)).toBe("—");
  expect(formatSandboxHours(0)).toBe("0 h");
  expect(formatSandboxHours(1)).toBe("<0.1 h");
  expect(formatSandboxHours(90)).toBe("1.5 h");
  expect(formatSandboxHours(300)).toBe("5 h");
  expect(formatHoursTick(0)).toBe("0 h");
  expect(formatHoursTick(0.02)).toBe("<0.1 h");
  expect(formatHoursTick(2.5)).toBe("2.5 h");
  expect(formatHoursTick(1500)).toBe("1.5K h");
});

test("Plan limits stands under You, above the workspace's filters", async () => {
  const { container } = mountUsage(ACME);

  await vi.waitFor(() => expect(container.textContent).toContain("60K"));

  const [you, workspace] = container.querySelectorAll("section.ui-settings-group");
  expect(you?.querySelector("h2")?.textContent).toBe("You");
  expect(you?.querySelector("h3")?.textContent).toBe("Plan limits");
  expect(workspace?.querySelector("h2")?.textContent).toBe("Workspace");
  expect(workspace?.querySelector('button[aria-label="Provider: All providers"]')).not.toBeNull();
});
