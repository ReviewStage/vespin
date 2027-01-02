// @vitest-environment jsdom

import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { ACT_KIND } from "@repo/host/acts";
import { UPDATE_STATUS } from "@repo/settings/update";
import { act, createElement, type ReactElement, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type AnyAct, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState, signedInAs } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace, SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { SidebarFoot } from "./sidebar-foot.js";
import { UsagePopover } from "./usage-popover.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const FIVE_HOURS = 5 * 60;

const WEEK = 7 * 24 * 60;

const ROW_HEIGHT = 20;

const MINUTE_MS = 60 * 1000;

const CLAUDE: SubscriptionKeySummary = {
  provider: MODEL_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  hint: "…41d0",
  addedAt: 1,
  statusAt: 1,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  id: "claude",
  position: 0,
  usageWindows: [
    { usedPercent: 38, windowMins: FIVE_HOURS },
    { usedPercent: 61, windowMins: WEEK },
  ],
};

const CHATGPT: SubscriptionKeySummary = {
  ...CLAUDE,
  provider: MODEL_PROVIDER.OPENAI,
  kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  id: "chatgpt",
};

let root: Root | undefined;

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = () => undefined;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function draw(element: ReactElement): Promise<readonly AnyAct[]> {
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return new Promise(() => {});
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions: [CLAUDE, CHATGPT] } }),
      },
    },
  );

  root = createRoot(document.body.appendChild(document.createElement("div")));
  await redraw(element);

  return sent;
}

async function redraw(element: ReactElement): Promise<void> {
  act(() => root?.render(withQueryClient(inShownWorkspace(element))));
  await settle();
}

function openPopover(): Promise<readonly AnyAct[]> {
  const anchor: RefObject<HTMLElement | null> = {
    current: document.body.appendChild(document.createElement("button")),
  };

  return draw(createElement(UsagePopover, { anchor, open: true, onOpenChange: () => undefined }));
}

const foot = ({ shown, account }: { shown: boolean; account: AccountSnapshot }) =>
  createElement(SidebarFoot, {
    account,
    updates: {
      update: {
        status: UPDATE_STATUS.IDLE,
        currentVersion: "1.0.0",
        installSupported: true,
        upToDate: false,
      },
      build: { packaged: false },
      onCheck: async () => undefined,
      onInstall: () => undefined,
      onMoveToApplications: () => undefined,
      onOpenLatest: () => undefined,
    },
    shown,
    settingsOpen: false,
    callDocked: false,
    workspaceId: SHOWN_WORKSPACE,
    onSettings: undefined,
    onSettingsPreload: () => undefined,
    onSignOut: async () => undefined,
  });

const here = { shown: true, account: signedInAs(ACCOUNT).account };

const popover = () => document.querySelector('[role=dialog][aria-label="Usage"]');

const button = (label: string) =>
  vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`button[aria-label="${label}"]`);

    if (found === null) throw new Error(`No button ${label}`);

    return found;
  });

const writes = (sent: readonly AnyAct[]) =>
  sent.flatMap((request) => (request.kind === ACT_KIND.SETTING_UPDATE ? [request.payload] : []));

const headings = () =>
  [...document.querySelectorAll("ol > li")].map(
    (row) => row.querySelector("[data-section-order-handle]")?.textContent,
  );

test("a first pin saves the default pins with it, and a second builds on the first before it lands", async () => {
  const sent = await openPopover();
  const weekly = await button("Pin to sidebar: Claude Weekly");
  act(() => weekly.click());
  await settle();
  const unpin = await button("Unpin from sidebar: Codex 5-hour");
  act(() => unpin.click());
  await settle();

  expect(writes(sent)).toEqual([
    {
      field: "pinnedUsageWindows",
      value: JSON.stringify(["anthropic:300", "openai:300", "anthropic:10080"]),
    },
    {
      field: "pinnedUsageWindows",
      value: JSON.stringify(["anthropic:300", "anthropic:10080"]),
    },
  ]);
});

test("a provider dragged by its heading stands in its new place and saves the order apart from billing", async () => {
  const sent = await openPopover();
  await vi.waitFor(() => expect(headings()).toEqual(["Claude", "Codex"]));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = this.tagName === "LI" ? [...(this.parentElement?.children ?? [])].indexOf(this) : 0;

    return new DOMRect(0, at * ROW_HEIGHT, 100, ROW_HEIGHT);
  });

  const pointer = (type: string, clientY: number) =>
    new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY });

  await act(async () => {
    document.querySelector("[data-section-order-handle]")?.dispatchEvent(pointer("pointerdown", 5));
    window.dispatchEvent(pointer("pointermove", ROW_HEIGHT + 5));
    window.dispatchEvent(pointer("pointerup", ROW_HEIGHT + 5));
  });
  await settle();

  expect(headings()).toEqual(["Codex", "Claude"]);
  expect(writes(sent)).toEqual([
    {
      field: "usageProviderOrder",
      value: JSON.stringify(["openai", "anthropic", "google", "cursor"]),
    },
  ]);
  expect(sent.map(({ kind }) => kind)).not.toContain(ACT_KIND.SUBSCRIPTIONS_REORDER);
});

test("Remaining turns every meter over and is saved", async () => {
  const sent = await openPopover();
  const options = await button("Usage options");
  act(() => options.click());

  const remaining = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>("[role=radio]")].find(
      (each) => each.textContent === "Remaining",
    );

    if (found === undefined) throw new Error("No Remaining choice");

    return found;
  });

  act(() => remaining.click());
  await settle();

  expect(writes(sent)).toEqual([
    { field: "usageDisplayMode", value: USAGE_DISPLAY_MODE.REMAINING },
  ]);
  expect(document.body.textContent).toContain("62%");
  expect(document.body.textContent).not.toContain("38%");
});

test("one refresh reads every connected plan", async () => {
  const sent = await openPopover();
  const refresh = await button("Refresh usage");
  act(() => refresh.click());
  await settle();

  expect(
    sent.flatMap((request) =>
      request.kind === ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE ? [request.payload] : [],
    ),
  ).toEqual([
    { subscriptionId: "claude", workspaceId: SHOWN_WORKSPACE },
    { subscriptionId: "chatgpt", workspaceId: SHOWN_WORKSPACE },
  ]);
});

test.each([
  { gone: "the sidebar hides", shown: false, account: signedInAs(ACCOUNT).account },
  { gone: "the member signs out", shown: true, account: { status: ACCOUNT_STATUS.SIGNED_OUT } },
])("Usage opened from the account menu stays closed once $gone and returns", async (away) => {
  await draw(foot(here));
  act(() => document.querySelector<HTMLElement>("button[aria-haspopup=menu]")?.click());

  const usage = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
      (each) => each.textContent === "Usage",
    );

    if (found === undefined) throw new Error("No Usage in the account menu");

    return found;
  });

  act(() => usage.click());
  await vi.waitFor(() => expect(popover()).not.toBeNull());

  await redraw(foot(away));
  await redraw(foot(here));
  await vi.waitFor(() => expect(popover()).toBeNull());
});

test("the sidebar's strip opens Usage, whose switch takes the strip away and leaves Usage open", async () => {
  const sent = await draw(foot(here));
  const strip = await button("Usage: Claude 5-hour 38%, Codex 5-hour 38%");
  act(() => strip.click());
  const options = await button("Usage options");
  act(() => options.click());

  const shown = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>("[role=switch]");

    if (found === null) throw new Error("No Show in sidebar switch");

    return found;
  });

  act(() => shown.click());
  await settle();

  expect(writes(sent)).toEqual([{ field: "usageInSidebar", value: false }]);
  expect(strip.isConnected).toBe(false);
  expect(popover()).not.toBeNull();
});

test("a second press on the strip closes Usage", async () => {
  await draw(foot(here));
  const strip = await button("Usage: Claude 5-hour 38%, Codex 5-hour 38%");

  const press = async () => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      await act(async () => {
        strip.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
      });
    }

    await act(async () => strip.click());
    await settle();
  };

  await press();
  await vi.waitFor(() => expect(popover()).not.toBeNull());

  await press();
  await vi.waitFor(() => expect(popover()).toBeNull());
  expect(strip.getAttribute("aria-expanded")).toBe("false");
});

test("the strip rereads usage every five minutes while it is shown, and not once hidden", async () => {
  const start = Date.parse("2027-01-01T12:00:00Z");
  const clock = vi.spyOn(Date, "now").mockReturnValue(start);
  const sent = await draw(foot(here));
  const rereads = () => sent.filter(({ kind }) => kind === ACT_KIND.PROVIDER_KEYS_RETRY).length;
  const first = rereads();

  clock.mockReturnValue(start + 4 * MINUTE_MS);
  await redraw(foot({ ...here }));
  expect(rereads()).toBe(first);

  clock.mockReturnValue(start + 5 * MINUTE_MS);
  await redraw(foot({ ...here }));
  expect(rereads()).toBe(first + 1);

  clock.mockReturnValue(start + 10 * MINUTE_MS);
  await redraw(foot({ ...here, shown: false }));
  expect(rereads()).toBe(first + 1);
});
