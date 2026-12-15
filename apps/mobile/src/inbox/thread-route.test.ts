import { describe, expect, it } from "vitest";
import { inboxThreadHref } from "./thread-route.js";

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
