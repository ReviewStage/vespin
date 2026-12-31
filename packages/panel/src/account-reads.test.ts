// @vitest-environment jsdom

import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { LiveReadEvent } from "@repo/host/contract";
import { heldValue } from "@repo/host/held-read";
import { agentOriginQuery, useRead } from "@repo/host/react";
import { Option } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { useDevicePresence } from "./device-presence.js";
import { useMachineAsks } from "./machine-asks.js";
import { useMachineSettings } from "./settings/machine-settings-section.js";
import { useLaterHeld } from "./tasks/message-later.js";
import { fakeActPort, fakeAppBridge } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";
import { liveStreams } from "./testing/live-streams.js";
import { useViewChoice } from "./view-choices.js";

const HOST = { id: "host-1", name: "Dana's Mac" };

const MACHINE = { ...HOST, host: true, listening: true, isDefault: true };

const ASK = {
  id: "ask-1",
  deviceId: HOST.id,
  subject: { command: "ls" },
  askedAt: 1,
  expiresAt: 2,
  lapsed: false,
};

const LATER = {
  id: "later-1",
  subject: { kind: LATER_SUBJECT.MESSAGE, agentId: "agent-1", chatId: "chat-1" },
  remindAt: null,
  completedAt: null,
};

const FOLDED = VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS;

const CHOICE = { id: "choice-1", key: FOLDED, workspaceId: null, value: ["pinned"] };

const ORIGIN = { automationId: "automation-1" };

const READS = [
  {
    kind: ACT_KIND.HOSTS_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.HOSTS,
    rows: { hosts: [HOST], installScriptUrl: "https://example.test/install" },
    useDrawn: () => [...useDevicePresence(true).hosts.values()],
    drawn: [HOST],
  },
  {
    kind: ACT_KIND.MACHINES_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.MACHINES,
    rows: [MACHINE],
    useDrawn: () => useMachineSettings(true).machines,
    drawn: [MACHINE],
  },
  {
    kind: ACT_KIND.MACHINE_ASKS_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.MACHINE_ASKS,
    rows: [ASK],
    useDrawn: useMachineAsks,
    drawn: [ASK],
  },
  {
    kind: ACT_KIND.LATER_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.LATER,
    rows: [LATER],
    useDrawn: () => heldValue(useLaterHeld()),
    drawn: [LATER],
  },
  {
    kind: ACT_KIND.VIEW_CHOICES_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.VIEW_CHOICES,
    rows: [CHOICE],
    useDrawn: () => Option.getOrUndefined(useViewChoice(FOLDED, null).value),
    drawn: CHOICE.value,
  },
  {
    kind: ACT_KIND.AGENTS_ORIGIN_FOLLOW,
    asked: { agentId: "agent-1" },
    slice: LIVE_READ.AGENT_ORIGINS,
    rows: ORIGIN,
    useDrawn: () => heldValue(useRead(agentOriginQuery("agent-1"))),
    drawn: ORIGIN,
  },
] as const;

type AskedKey = (typeof READS)[number]["asked"];

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

test.each(READS)(
  "$slice draws what the host streams, with no app state write, and lets its follow go",
  async ({ kind, asked, slice, rows, useDrawn, drawn }) => {
    const { open, follow } = liveStreams<typeof kind>();
    const opened = vi.fn<(key: AskedKey) => void>();
    fakeAppBridge({});
    fakeActPort({
      [ACT_KIND.HOSTS_ALLOWED_APPS]: () => Promise.resolve({ machines: [] }),
      [kind]: (key: AskedKey) => {
        opened(key);

        return Promise.resolve(follow());
      },
    });
    writeAppState(signedInAs({ id: "dana", email: "dana@example.com", name: "Dana" }));

    let now: unknown;

    function Reader(): null {
      now = useDrawn();

      return null;
    }

    root = createRoot(document.createElement("div"));
    await act(async () => root?.render(withQueryClient(createElement(Reader))));
    await vi.waitFor(() => expect(open.size).toBe(1));
    expect(opened).toHaveBeenCalledExactlyOnceWith(asked);
    expect(now).not.toEqual(drawn);

    const event: LiveReadEvent = { slice, read: { rows } };
    await act(async () => {
      for (const tell of open) await tell(event);
    });
    await vi.waitFor(() => expect(now).toEqual(drawn));

    act(() => root?.unmount());
    await vi.waitFor(() => expect(open.size).toBe(0));
  },
);
