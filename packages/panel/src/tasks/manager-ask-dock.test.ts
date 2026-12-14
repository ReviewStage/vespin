// @vitest-environment jsdom

import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDraftsOwner } from "../composer-drafts.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { ManagerAskDock } from "./manager-ask-dock.js";
import { type ManagerAsks, ManagerAsksProvider } from "./manager-chat-ask.js";
import { type OpenedThread, ThreadDoorsProvider } from "./manager-chat-threads.js";
import { useTaskInbox } from "./use-task-inbox.js";

const MANAGER_ID = "agent-manager";

const READER_ID = "user-ada";

const OTHER_PERSON = { userId: "user-grace", name: "Grace Hopper" } as const;

let root: Root | undefined;

let container: HTMLDivElement | undefined;

function askItem({
  id,
  key,
  title,
  updatedAt,
  status = INBOX_STATUS.OPEN,
  waitsOn,
  ask = {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Ship it" }, { label: "Wait" }],
    status: INBOX_ASK_STATUS.OPEN,
  },
}: {
  id: string;
  key: string;
  title: string;
  updatedAt: number;
  status?: InboxItem["status"];
  waitsOn?: InboxItem["waitsOn"];
  ask?: NonNullable<NonNullable<InboxItem["thread"]>[number]["ask"]>;
}): InboxItem {
  return {
    id,
    agentId: MANAGER_ID,
    key,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: status === INBOX_STATUS.OPEN,
    status,
    unread: false,
    postedAt: updatedAt,
    updatedAt,
    ...(waitsOn === undefined ? undefined : { waitsOn }),
    thread: [
      {
        id: `${id}-m1`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: title,
        createdAt: updatedAt,
        ask,
      },
    ],
  };
}

function renderDock({
  byMessage,
  open,
  onOpen = vi.fn(),
  onOpenMessage,
  rootOf,
}: {
  byMessage: ReadonlyMap<string, InboxItem>;
  open?: string | undefined;
  onOpen?: (opened: OpenedThread) => void;
  onOpenMessage?: ((messageId: string) => void) | undefined;
  rootOf?: ((messageId: string) => string | undefined) | undefined;
}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  const opened = vi.fn(onOpen);
  const openedMessage = onOpenMessage === undefined ? undefined : vi.fn(onOpenMessage);
  const control = agentsControl({});

  function WithAsks({ children }: { children: ReactNode }): ReactNode {
    useDraftsOwner(undefined);

    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: MANAGER_ID,
      shown: false,
      waiting: false,
      readerId: READER_ID,
      agents: control,
    });

    const asks: ManagerAsks = {
      byMessage,
      inbox,
      agents: control,
      readerId: READER_ID,
      workspaceId: "ws-1",
      onResolve: () => undefined,
    };

    return createElement(ManagerAsksProvider, { value: asks }, children);
  }

  act(() => {
    root?.render(
      withQueryClient(
        createElement(
          WithAsks,
          null,
          createElement(
            ThreadDoorsProvider,
            { value: { open, onOpen: opened, onOpenMessage: openedMessage } },
            createElement(ManagerAskDock, { agentId: MANAGER_ID, rootOf }),
          ),
        ),
      ),
    );
  });

  return { opened, openedMessage, element: container };
}

function buttonByLabel(scope: HTMLElement, label: string): HTMLButtonElement | null {
  return scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
  container = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ManagerAskDock", () => {
  it("hides when there are zero open reader asks", () => {
    const empty = renderDock({ byMessage: new Map() });
    expect(empty.element.textContent).toBe("");

    act(() => root?.unmount());
    container?.remove();

    const filtered = renderDock({
      byMessage: new Map([
        [
          "a1b2c3d4",
          askItem({
            id: "settled",
            key: "a1b2c3d4",
            title: "Already answered",
            updatedAt: 100,
            status: INBOX_STATUS.ANSWERED,
          }),
        ],
        [
          "b2c3d4e5",
          askItem({
            id: "other-reader",
            key: "b2c3d4e5",
            title: "Waiting on Grace",
            updatedAt: 200,
            waitsOn: OTHER_PERSON,
          }),
        ],
        [
          "c3d4e5f6",
          askItem({
            id: "setup-card",
            key: "c3d4e5f6",
            title: "Connect GitHub",
            updatedAt: 300,
            ask: {
              type: INBOX_ASK.SETUP,
              card: SETUP_CARD.CONNECT,
              key: "github",
              title: "Connect GitHub",
              status: INBOX_ASK_STATUS.OPEN,
            },
          }),
        ],
      ]),
    });

    expect(filtered.element.textContent).toBe("");
  });

  it("shows a single open reader ask without cycle controls and opens its thread on click", () => {
    const item = askItem({
      id: "ask-1",
      key: "a1b2c3d4",
      title: "Ship invites without the audit log line?",
      updatedAt: 100,
    });

    const { opened, element } = renderDock({
      byMessage: new Map([["a1b2c3d4", item]]),
    });

    expect(element.textContent).toContain("Ship invites without the audit log line?");
    expect(buttonByLabel(element, "Previous question")).toBeNull();
    expect(buttonByLabel(element, "Next question")).toBeNull();

    const openButton = buttonByLabel(element, "Open thread");
    expect(openButton).not.toBeNull();

    act(() => {
      openButton?.click();
    });

    expect(opened).toHaveBeenCalledWith({ agentId: MANAGER_ID, root: "a1b2c3d4" });

    const rowButton = Array.from(element.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Ship invites without the audit log line?"),
    );

    expect(rowButton).toBeDefined();

    act(() => {
      rowButton?.click();
    });

    expect(opened).toHaveBeenLastCalledWith({ agentId: MANAGER_ID, root: "a1b2c3d4" });
  });

  it("cycles across multiple open reader asks and opens the selected ask", () => {
    const first = askItem({
      id: "ask-1",
      key: "11111111",
      title: "Older question",
      updatedAt: 100,
    });

    const second = askItem({
      id: "ask-2",
      key: "22222222",
      title: "Middle question",
      updatedAt: 200,
    });

    const third = askItem({
      id: "ask-3",
      key: "33333333",
      title: "Newest question",
      updatedAt: 300,
    });

    const { opened, element } = renderDock({
      byMessage: new Map([
        ["11111111", first],
        ["22222222", second],
        ["33333333", third],
      ]),
    });

    expect(element.textContent).toContain("Newest question");
    expect(element.textContent).toContain("1 of 3");

    const next = buttonByLabel(element, "Next question");
    const previous = buttonByLabel(element, "Previous question");
    expect(next).not.toBeNull();
    expect(previous).not.toBeNull();

    act(() => {
      next?.click();
    });

    expect(element.textContent).toContain("Middle question");
    expect(element.textContent).toContain("2 of 3");

    act(() => {
      next?.click();
    });

    expect(element.textContent).toContain("Older question");
    expect(element.textContent).toContain("3 of 3");

    act(() => {
      next?.click();
    });

    expect(element.textContent).toContain("Newest question");
    expect(element.textContent).toContain("1 of 3");

    act(() => {
      previous?.click();
    });

    expect(element.textContent).toContain("Older question");
    expect(element.textContent).toContain("3 of 3");

    const openButton = buttonByLabel(element, "Open thread");
    act(() => {
      openButton?.click();
    });

    expect(opened).toHaveBeenCalledWith({ agentId: MANAGER_ID, root: "11111111" });
  });

  it("stays visible and marks the current ask when its thread is open", () => {
    const replyAsk = askItem({
      id: "ask-reply",
      key: "44444444",
      title: "Follow-up in thread",
      updatedAt: 200,
    });

    const otherAsk = askItem({
      id: "ask-other",
      key: "55555555",
      title: "Cut the release?",
      updatedAt: 100,
    });

    const rootOf = (messageId: string) => (messageId === "44444444" ? "root-4444" : undefined);

    const { opened, element } = renderDock({
      byMessage: new Map([
        ["44444444", replyAsk],
        ["55555555", otherAsk],
      ]),
      open: "root-4444",
      rootOf,
    });

    expect(element.textContent).toContain("Follow-up in thread");
    expect(element.textContent).toContain("1 of 2");

    const currentRow = Array.from(element.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Follow-up in thread"),
    );

    expect(currentRow?.getAttribute("aria-current")).toBe("true");

    act(() => {
      buttonByLabel(element, "Next question")?.click();
    });

    expect(element.textContent).toContain("Cut the release?");
    expect(element.textContent).toContain("2 of 2");

    act(() => {
      buttonByLabel(element, "Open thread")?.click();
    });

    expect(opened).toHaveBeenCalledWith({ agentId: MANAGER_ID, root: "55555555" });
  });

  it("opens through onOpenMessage when provided so thread-mode reveal resolves older replies", () => {
    const olderReply = askItem({
      id: "ask-older-reply",
      key: "66666666",
      title: "Older reply ask",
      updatedAt: 100,
    });

    const { opened, openedMessage, element } = renderDock({
      byMessage: new Map([["66666666", olderReply]]),
      onOpenMessage: vi.fn(),
    });

    act(() => {
      buttonByLabel(element, "Open thread")?.click();
    });

    expect(openedMessage).toHaveBeenCalledWith("66666666");
    expect(opened).not.toHaveBeenCalled();
  });
});
