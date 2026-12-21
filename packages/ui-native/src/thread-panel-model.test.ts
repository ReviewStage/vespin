import { expect, test } from "vitest";
import {
  moveThreadPanel,
  openPanelThread,
  type PanelThread,
  threadPanelStart,
} from "./thread-panel-model.js";

const THREAD: PanelThread = { agentId: "manager", root: "root", tab: undefined };

const WIDE = { collapsed: false, upright: false } as const;

const UPRIGHT = { collapsed: false, upright: true } as const;

const NO_PAGE = { pathname: "", tab: undefined } as const;

test("an upright regular window opens a thread as a page rather than over the chat", () => {
  const opened = openPanelThread(threadPanelStart(UPRIGHT), THREAD);

  expect(opened.state.open).toBeUndefined();
  expect(opened.push).toEqual({
    pathname: "/(agents)/agents/[id]/thread/[root]",
    params: { id: "manager", root: "root" },
  });
});

test("turning upright moves an open side thread onto its page", () => {
  const side = openPanelThread(threadPanelStart(WIDE), THREAD).state;
  const moved = moveThreadPanel(side, UPRIGHT, NO_PAGE);

  expect(side.open).toEqual(THREAD);
  expect(moved.state.open).toBeUndefined();
  expect(moved.push?.params).toEqual({ id: "manager", root: "root" });
});

test("turning wide moves a standing thread page back beside the chat", () => {
  const page = { pathname: "/agents/manager/thread/root", tab: undefined };
  const moved = moveThreadPanel(threadPanelStart(UPRIGHT), WIDE, page);

  expect(moved.pop).toBe(true);
  expect(moved.state.open).toEqual(THREAD);
});
