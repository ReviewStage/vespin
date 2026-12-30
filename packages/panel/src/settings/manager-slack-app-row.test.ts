// @vitest-environment jsdom

import { LIVE_READ } from "@repo/features/live-wire";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRowState,
} from "@repo/features/slack-manager-app-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { advanceFakeTimers, withQueryClient } from "../testing/copy-feedback.js";
import { ManagerSlackAppRow } from "./manager-slack-app-row.js";

const WORKSPACE_ID = "workspace-acme";
const AGENT_ID = "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8";

const ACME_SLACK = { configured: true, team: { id: "T0ACME", name: "Acme" } };

const roots: Root[] = [];

afterEach(() => {
  vi.useRealTimers();

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function mountRow(
  slack: { configured: boolean; team?: typeof ACME_SLACK.team } = ACME_SLACK,
  room: ShellRoom = SHELL_ROOM.WIDE,
): HTMLElement {
  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [WORKSPACE_ID]: {
          rows: {
            linear: { configured: false, organizations: [] },
            slack,
            sentry: { configured: false, installations: [] },
          },
        },
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          ShellRoomContext.Provider,
          { value: room },
          createElement(ManagerSlackAppRow, { workspaceId: WORKSPACE_ID, agentId: AGENT_ID }),
        ),
      ),
    ),
  );

  return container;
}

function listAnswer(state: SlackManagerAppRowState): SlackManagerAppListAnswer {
  return {
    managers: [{ agentId: AGENT_ID, title: "Release manager", state }],
  };
}

function buttons(within: ParentNode): HTMLButtonElement[] {
  return [...within.querySelectorAll("button")];
}

function buttonNamed(within: ParentNode, text: string): HTMLButtonElement | undefined {
  return buttons(within).find((candidate) => candidate.textContent?.trim() === text);
}

function moreButton(within: ParentNode): HTMLButtonElement | undefined {
  return buttons(within).find((candidate) =>
    candidate.getAttribute("aria-label")?.includes("Slack app"),
  );
}

test("installed Slack app tucks Reinstall into the overflow menu instead of an inline button", async () => {
  let installs = 0;

  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve(listAnswer(SLACK_MANAGER_APP_ROW_STATE.INSTALLED)),
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () => {
      installs += 1;

      return Promise.resolve({});
    },
  });

  const container = mountRow();

  await vi.waitFor(() => expect(container.textContent).toContain("Installed"));

  expect(buttonNamed(container, "Reinstall")).toBeUndefined();
  expect(buttonNamed(container, "Install")).toBeUndefined();

  const trigger = moreButton(container);
  expect(trigger).toBeDefined();

  await act(async () => trigger?.click());

  const reinstallItem = [...document.body.querySelectorAll('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === "Reinstall",
  );

  expect(reinstallItem).toBeDefined();

  await act(async () => {
    reinstallItem?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  await vi.waitFor(() => expect(installs).toBe(1));
});

test("clicking Install polls until the app flips to Installed and then stops polling", async () => {
  vi.useFakeTimers();

  let state: SlackManagerAppRowState = SLACK_MANAGER_APP_ROW_STATE.CREATED;

  let reads = 0;

  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () => {
      reads += 1;

      return Promise.resolve(listAnswer(state));
    },
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () => Promise.resolve({}),
  });

  const container = mountRow();

  await advanceFakeTimers(0);

  const installButton = buttonNamed(container, "Install");
  expect(installButton).toBeDefined();
  expect(moreButton(container)).toBeUndefined();

  act(() => {
    installButton?.click();
  });
  await advanceFakeTimers(0);

  const readsAfterClick = reads;

  state = SLACK_MANAGER_APP_ROW_STATE.INSTALLED;

  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(50);
  });

  expect(reads).toBeGreaterThan(readsAfterClick);
  expect(container.textContent).toContain("Installed");
  expect(buttonNamed(container, "Install")).toBeUndefined();
  expect(moreButton(container)).toBeDefined();

  const readsOnceInstalled = reads;

  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });

  expect(reads).toBe(readsOnceInstalled);
});

test("pending install polling stops after the bounded window and never starts on refusal", async () => {
  vi.useFakeTimers();

  let reads = 0;
  let refuse = true;

  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () => {
      reads += 1;

      return Promise.resolve(listAnswer(SLACK_MANAGER_APP_ROW_STATE.CREATED));
    },
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () =>
      Promise.resolve(refuse ? { failure: SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED } : {}),
  });

  const container = mountRow();

  await advanceFakeTimers(0);

  act(() => {
    buttonNamed(container, "Install")?.click();
  });
  await advanceFakeTimers(0);

  const readsAfterRefusal = reads;

  await act(async () => {
    await vi.advanceTimersByTimeAsync(6_000);
  });

  expect(reads).toBe(readsAfterRefusal);

  refuse = false;

  act(() => {
    buttonNamed(container, "Install")?.click();
  });
  await advanceFakeTimers(0);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(120_000);
  });

  const readsAtLimit = reads;

  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });

  expect(reads).toBe(readsAtLimit);
});

test("returning focus to the window refetches and flips Install to Installed", async () => {
  let state: SlackManagerAppRowState = SLACK_MANAGER_APP_ROW_STATE.CREATED;

  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () => Promise.resolve(listAnswer(state)),
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () => Promise.resolve({}),
  });

  const container = mountRow();

  await vi.waitFor(() => expect(buttonNamed(container, "Install")).toBeDefined());

  state = SLACK_MANAGER_APP_ROW_STATE.INSTALLED;

  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });

  await vi.waitFor(() => expect(container.textContent).toContain("Installed"));
  expect(buttonNamed(container, "Install")).toBeUndefined();
  expect(moreButton(container)).toBeDefined();
});

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function dialogOf(): HTMLElement | null {
  return document.body.querySelector('[role="dialog"]');
}

test("an installed app shows its Slack handle and renames it in a dialog that keeps Slack's refusal in view", async () => {
  const asked: string[] = [];
  let clashing = true;

  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve({
        managers: [
          {
            agentId: AGENT_ID,
            title: "Release manager",
            state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
            handle: "Release bot",
            slackUrl: "https://slack.com/app_redirect?app=A0001&team=T0ACME",
          },
        ],
      }),
    [ACT_KIND.SLACK_MANAGER_APP_RENAME]: ({ handle }) => {
      asked.push(handle);

      return Promise.resolve(clashing ? { handle: null, clashingChannel: "releases" } : { handle });
    },
  });

  const container = mountRow();

  await vi.waitFor(() => expect(container.textContent).toContain("Installed as Release bot"));
  expect(buttonNamed(container, "Open in Slack")).toBeUndefined();
  expect(buttonNamed(container, "Release bot")).toBeUndefined();

  await act(async () => moreButton(container)?.click());

  const items = [...document.body.querySelectorAll('[role="menuitem"]')];

  expect(items.map((item) => item.textContent?.trim())).toEqual([
    "Open in Slack",
    "Rename…",
    "Reinstall",
  ]);

  await act(async () => {
    items[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  await vi.waitFor(() => expect(dialogOf()?.querySelector("input")?.value).toBe("Release bot"));
  const input = dialogOf()?.querySelector("input");

  if (input === null || input === undefined) return;

  expect(input.getAttribute("aria-label")).toBe("Slack handle");
  expect(dialogOf()?.textContent).not.toContain("Slack handle");

  typeInto(input, "  Releases ");
  await act(async () => buttonNamed(dialogOf() ?? document.body, "Save")?.click());

  await vi.waitFor(() =>
    expect(dialogOf()?.textContent).toContain("#releases already has this name"),
  );

  clashing = false;
  typeInto(input, "Ship captain");
  await act(async () => buttonNamed(dialogOf() ?? document.body, "Save")?.click());

  await vi.waitFor(() => expect(asked).toEqual(["Releases", "Ship captain"]));
  await vi.waitFor(() => expect(dialogOf()).toBeNull());
});

test("a Manager without its own app asks for configuration tokens only once Connect is pressed", async () => {
  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: false }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve(listAnswer(SLACK_MANAGER_APP_ROW_STATE.NONE)),
  });

  const container = mountRow();

  await vi.waitFor(() => expect(buttonNamed(container, "Connect")).toBeDefined());
  expect(container.textContent).not.toContain("configuration token");
  expect(container.querySelector("input")).toBeNull();

  await act(async () => buttonNamed(container, "Connect")?.click());

  await vi.waitFor(() =>
    expect(container.textContent).toContain(
      "Generate a configuration token for Acme at api.slack.com/apps.",
    ),
  );
});

test("refused tokens are said on the row while no Slack workspace is known", async () => {
  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve(listAnswer(SLACK_MANAGER_APP_ROW_STATE.CREATED)),
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () =>
      Promise.resolve({ failure: SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED }),
  });

  const container = mountRow({ configured: true });

  await vi.waitFor(() => expect(buttonNamed(container, "Install")).toBeDefined());
  await act(async () => buttonNamed(container, "Install")?.click());

  await vi.waitFor(() => expect(container.textContent).toContain("Slack refused"));
});

test("a first name Slack refuses stays in the field, marked invalid, until it is edited", async () => {
  const answer = Promise.withResolvers<{
    failure: typeof SLACK_MANAGER_APP_FAILURE.NAME_REFUSED;
  }>();

  fakeActPort({
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve({
        managers: [
          {
            agentId: AGENT_ID,
            title: "Growth & Customers",
            state: SLACK_MANAGER_APP_ROW_STATE.NONE,
            defaultHandle: "Growth & Customers",
          },
        ],
      }),
    [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: () => answer.promise,
  });

  const container = mountRow();

  await vi.waitFor(() => expect(buttonNamed(container, "Connect")).toBeDefined());
  await act(async () => buttonNamed(container, "Connect")?.click());
  await vi.waitFor(() => expect(container.querySelector("input")).not.toBeNull());
  const input = container.querySelector("input");

  if (input === null) return;

  await act(async () => buttonNamed(container, "Add to Slack")?.click());

  await vi.waitFor(() => expect(input.disabled).toBe(true));
  await act(async () => answer.resolve({ failure: SLACK_MANAGER_APP_FAILURE.NAME_REFUSED }));

  await vi.waitFor(() =>
    expect(container.textContent).toContain("Slack doesn't allow this name. Try another."),
  );
  expect(input.disabled).toBe(false);
  expect(input.value).toBe("Growth & Customers");
  expect(input.getAttribute("aria-invalid")).toBe("true");

  typeInto(input, "Growth and Customers");

  expect(container.textContent).not.toContain("Slack doesn't allow this name.");
  expect(input.getAttribute("aria-invalid")).not.toBe("true");
});

test.each([
  { room: SHELL_ROOM.NARROW, stacked: true },
  { room: SHELL_ROOM.WIDE, stacked: false },
])(
  "the first name's field and its button stack only on a phone ($room)",
  async ({ room, stacked }) => {
    fakeActPort({
      [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
      [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
        Promise.resolve(listAnswer(SLACK_MANAGER_APP_ROW_STATE.NONE)),
    });

    const container = mountRow(ACME_SLACK, room);

    await vi.waitFor(() => expect(buttonNamed(container, "Connect")).toBeDefined());
    await act(async () => buttonNamed(container, "Connect")?.click());
    await vi.waitFor(() => expect(buttonNamed(container, "Add to Slack")).toBeDefined());

    const line = buttonNamed(container, "Add to Slack")?.closest(".ui-inline");

    expect(line?.classList.contains("flex-wrap")).toBe(stacked);
    expect(line?.hasAttribute("data-grow-first")).toBe(stacked);
  },
);

test("a created app keeps Install beside its name", async () => {
  fakeActPort({
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve(listAnswer(SLACK_MANAGER_APP_ROW_STATE.CREATED)),
  });

  const container = mountRow(ACME_SLACK, SHELL_ROOM.NARROW);

  await vi.waitFor(() => expect(buttonNamed(container, "Install")).toBeDefined());

  const row = buttonNamed(container, "Install")?.closest(".ui-settings-row");

  expect(row?.getAttribute("data-controls")).toBe("beside");
});
