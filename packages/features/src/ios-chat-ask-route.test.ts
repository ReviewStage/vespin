import { describe, expect, it } from "vitest";
import {
  CHAT_ASK_FOCUS,
  chatAskPlaceOf,
  chatAskRoute,
  heldRouteOnTab,
  inboxItemOfRoute,
  inboxThreadHref,
} from "./ios-chat-ask-route.js";

const chat = { agentId: "manager-1", message: "ask-1", root: "root-1", placed: true };

describe("inboxThreadHref", () => {
  it("opens a placed Manager chat ask straight at its thread, naming the item it opened", () => {
    expect(inboxThreadHref("item-1", chat)).toEqual({
      pathname: "/agents/[id]/thread/[root]",
      params: { id: "manager-1", root: "root-1", message: "ask-1", opened: "item-1" },
    });
  });

  it("roots a Manager chat ask at its own message when no thread holds it", () => {
    expect(inboxThreadHref("item-1", { ...chat, root: undefined }).params).toEqual({
      id: "manager-1",
      root: "ask-1",
      message: "ask-1",
      opened: "item-1",
    });
  });

  it("opens the inbox thread page for an item that is not a Manager chat ask", () => {
    expect(inboxThreadHref("item/1", undefined)).toEqual({
      pathname: "/inbox/item%2F1",
      params: { stays: "page" },
    });
  });

  it("opens the inbox thread page while a Manager chat ask is still being placed", () => {
    expect(inboxThreadHref("item-1", { ...chat, placed: false }).pathname).toBe("/inbox/item-1");
  });
});

describe("chatAskRoute", () => {
  it("routes a placed Manager chat ask straight to its thread, focused and naming the item", () => {
    expect(chatAskRoute("item-1", chat, CHAT_ASK_FOCUS.ASK)).toBe(
      "/agents/manager-1/thread/root-1?ask=ask-1&opened=item-1",
    );
  });

  it("roots the thread at the ask itself when no thread holds it", () => {
    expect(chatAskRoute("item-1", { ...chat, root: undefined }, CHAT_ASK_FOCUS.MESSAGE)).toBe(
      "/agents/manager-1/thread/ask-1?message=ask-1&opened=item-1",
    );
  });

  it("leaves an ask still being placed, or no ask, to the inbox thread page", () => {
    expect(chatAskRoute("item-1", { ...chat, placed: false }, CHAT_ASK_FOCUS.ASK)).toBeUndefined();
    expect(chatAskRoute("item-1", undefined, CHAT_ASK_FOCUS.ASK)).toBeUndefined();
  });
});

describe("chatAskPlaceOf", () => {
  const unsought = { root: undefined, settled: false };

  it("places an ask whose thread is held", () => {
    expect(chatAskPlaceOf("manager-1", "ask-1", "root-1", unsought)).toEqual(chat);
  });

  it("waits on an ask whose thread is neither held nor read yet", () => {
    expect(chatAskPlaceOf("manager-1", "ask-1", undefined, unsought).placed).toBe(false);
  });

  it("places an ask once its thread was read, rooted where the read says", () => {
    expect(
      chatAskPlaceOf("manager-1", "ask-1", undefined, { root: "root-2", settled: true }),
    ).toEqual({ ...chat, root: "root-2" });
  });

  it("places an ask at itself once its read settled without a root", () => {
    expect(
      chatAskPlaceOf("manager-1", "ask-1", undefined, { root: undefined, settled: true }),
    ).toEqual({ ...chat, root: undefined });
  });
});

describe("inboxItemOfRoute", () => {
  it("names the item an inbox thread route opens", () => {
    expect(inboxItemOfRoute("/inbox/item%2F1")).toBe("item/1");
    expect(inboxItemOfRoute("/inbox/item-1?message=m-1")).toBe("item-1");
  });

  it("names no item for the Inbox, Catch Up, or another tab's route", () => {
    expect(inboxItemOfRoute("/inbox")).toBeUndefined();
    expect(inboxItemOfRoute("/inbox/catch-up?item=item-1")).toBeUndefined();
    expect(inboxItemOfRoute("/agents/manager-1")).toBeUndefined();
  });
});

describe("heldRouteOnTab", () => {
  it("keeps a resolved Manager thread on the tab the Inbox route was placed on", () => {
    expect(
      heldRouteOnTab("/(inbox)/inbox/item-1", "/agents/manager-1/thread/root-1?message=ask-1"),
    ).toBe("/(inbox)/agents/manager-1/thread/root-1?message=ask-1");
  });

  it("places a resolved Manager thread on its own tab when the Inbox route named none", () => {
    expect(heldRouteOnTab("/inbox/item-1", "/agents/manager-1/thread/root-1")).toBe(
      "/(agents)/agents/manager-1/thread/root-1",
    );
  });
});
